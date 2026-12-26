import type { Context } from "@deepseek-ai/cordis";
import CredentialProvider, {
  credentialRef,
  type CredentialRef,
} from "@deepseek-ai/dsh-credentials";
import LlmRuntime from "@deepseek-ai/dsh-llm";
import * as PiAi from "@deepseek-ai/dsh-llm-pi-ai";
import { DOUBAO_SPEECH_ID, modelKind } from "../../../shared/modelCatalog.mjs";
import { getReasoningOptions } from "../../../shared/llmEndpoint.mjs";
import { randomToken } from "../auth";
import {
  loadLlmProviders,
  openAiCompatibility,
  normalizeAdviceEndpoint,
  type StoredLlmProvider,
} from "../llm";
import {
  applyProviderHeaders,
  mergeProviderBody,
  openCodeGoHeaders,
} from "../llmHeaders";
import { chatModelSpec } from "../modelWindows";

type Route = {
  ref: CredentialRef;
  baseUrl: string;
  protocol: StoredLlmProvider["protocol"];
  headers?: StoredLlmProvider["headers"];
  extraBody?: StoredLlmProvider["extraBody"];
  signature: string;
  registration: PiAi.PiAiProviderRegistration;
};

// D1 is the only credential store. Resolve at dispatch, including for a
// prepared call. A new endpoint must never supply a key to an old route.
class ProviderKeys extends CredentialProvider {
  constructor(
    ctx: Context,
    private db: D1Database,
    private routes: Map<string, Route>,
  ) {
    super(ctx);
  }
  async resolve(ref: CredentialRef) {
    const found = Array.from(this.routes).find(
      ([, route]) => route.ref === ref,
    );
    if (!found) return;
    const [id, route] = found;
    const providers = await loadLlmProviders(
      this.db.withSession("first-primary"),
    );
    const provider = providers.find(
      (p) =>
        p.id === id &&
        p.baseUrl === route.baseUrl &&
        p.protocol === route.protocol,
    );
    // Pi resolves the credential before request-fetch on every dispatch.
    // Keep these values out of the provider profile and its signature.
    route.headers = provider?.headers;
    route.extraBody = provider?.extraBody;
    if (provider?.apiKey) return { value: provider.apiKey, source: "d1" };
  }
  async describe(ref: CredentialRef) {
    const credential = await this.resolve(ref);
    return {
      configured: !!credential,
      writable: false,
      source: credential?.source,
    };
  }
  // Settings owns writes. The application stores API keys, no OAuth records.
  async readRecord() {
    return undefined;
  }
  async listRecords() {
    return [];
  }
  async describeRecord() {
    return { configured: false, writable: false };
  }
  async set(): Promise<never> {
    throw new Error("请在供应商设置中管理密钥");
  }
  unset = this.set;
  modifyRecord = this.set;
  deleteRecord = this.set;
}

function profileFor(
  provider: StoredLlmProvider,
): PiAi.PiAiProviderProfile | undefined {
  const anthropic = provider.protocol === "anthropic";
  const models: PiAi.PiAiModelProfile[] = [];
  for (const m of provider.models) {
    if (modelKind(m) !== "text") continue;
    const { contextWindow, maxTokens, imageInput } = chatModelSpec(
      provider.baseUrl,
      m,
    );
    const levels = getReasoningOptions(provider.protocol, m.id)?.levels;
    models.push({
      id: m.id,
      name: m.label,
      contextWindow,
      maxTokens,
      input: imageInput ? ["text", "image"] : ["text"],
      reasoningEfforts:
        levels &&
        Object.fromEntries(
          levels.map((level) =>
            level === "none" ? ["off", null] : [level, level],
          ),
        ),
      // A custom provider ID has no Anthropic catalog defaults. Use effort
      // within the chosen output limit instead of adding a second token budget.
      compat: anthropic
        ? levels && { forceAdaptiveThinking: true }
        : openAiCompatibility(m.id),
    });
  }
  // Empty lists mean "use all built-ins" upstream, not a disabled route.
  if (!models.length) return;
  const endpoint = new URL(
    normalizeAdviceEndpoint(provider.baseUrl, provider.protocol),
  );
  endpoint.search = "";
  endpoint.hash = "";
  endpoint.pathname = endpoint.pathname.replace(
    anthropic ? /\/v1\/messages$/ : /\/chat\/completions$/,
    "",
  );
  return {
    displayName: provider.name,
    cacheRetention: "none",
    api: anthropic ? "anthropic-messages" : "openai-completions",
    baseURL: endpoint.toString().replace(/\/$/, ""),
    models,
  };
}

export async function installLlm(
  ctx: Context,
  db: D1Database,
  chatSessionId?: string,
) {
  const routes = new Map<string, Route>();
  await ctx.plugin(LlmRuntime);
  new ProviderKeys(ctx, db, routes);
  // SDKs concatenate paths before parsing the URL. Keep a configured
  // query string and custom API path intact, along with SDK-only parameters.
  ctx.on("llm-pi-ai/request-fetch", (id, ref, options, next) => {
    const route = routes.get(id);
    if (!route || route.ref !== ref) return next();
    const endpoint = normalizeAdviceEndpoint(route.baseUrl, route.protocol);
    const { headers, extraBody } = route;
    // Transient agents have their own ID. A shared host supplies the current
    // conversation on each dispatch, never on the provider route.
    const sessionId = chatSessionId ?? options.sessionId;
    return async (input, init) => {
      const target = new URL(endpoint);
      const requestUrl = new URL(input instanceof Request ? input.url : input);
      requestUrl.searchParams.forEach((value, key) => {
        if (!target.searchParams.has(key))
          target.searchParams.append(key, value);
      });
      const destination =
        input instanceof Request ? new Request(target, input) : target;
      const goHeaders = openCodeGoHeaders(target, sessionId);
      if (!headers?.length && !extraBody && !goHeaders)
        return fetch(destination, init);
      // Apply after Pi and the SDK have set their own User-Agent.
      const request = new Request(destination, init);
      applyProviderHeaders(request.headers, goHeaders);
      applyProviderHeaders(request.headers, headers);
      if (!extraBody) return fetch(request, { redirect: "manual" });
      const body = await request.json<Record<string, unknown>>();
      return fetch(target, {
        ...init,
        method: request.method,
        headers: request.headers,
        signal: request.signal,
        redirect: "manual",
        body: JSON.stringify(mergeProviderBody(body, extraBody, sessionId)),
      });
    };
  });
  await ctx.plugin(PiAi, {});
  // Keep the plugin and its prepared snapshots alive across settings edits.
  return async function refreshProviders(
    providers: StoredLlmProvider[],
    active: { providerId: string; model: string }[] = [],
  ) {
    const removed = new Set(routes.keys());
    for (const provider of providers) {
      const { id, baseUrl, protocol, name } = provider;
      // selectLlmProvider also admits manual text model IDs. Keep them in
      // the adapter snapshot while any admitted turn still needs them.
      const models = [...provider.models];
      for (const { providerId, model } of active) {
        if (providerId === id && !models.some((m) => m.id === model))
          models.push({ id: model });
      }
      if (id === DOUBAO_SPEECH_ID || !provider.apiKey) continue;
      const existing = routes.get(id);
      const sameEndpoint =
        existing?.baseUrl === baseUrl && existing.protocol === protocol;
      // Leave the adapter's model collection and prefix caches intact when
      // only a credential changed. Never retain a key in the comparison.
      const signature = JSON.stringify([name, models]);
      if (sameEndpoint && existing.signature === signature) {
        removed.delete(id);
        continue;
      }
      const profile = profileFor({ ...provider, models });
      if (!profile) continue;
      removed.delete(id);
      const ref = sameEndpoint
        ? existing.ref
        : credentialRef("FOUR_PLANS_" + randomToken(12));
      profile.apiKeyEnv = ref;
      if (existing) existing.registration.replace(profile);
      const registration =
        existing?.registration ?? ctx.piAiProviders.register(id, profile);
      routes.set(id, { ref, baseUrl, protocol, signature, registration });
    }
    for (const id of removed) {
      routes.get(id)?.registration();
      routes.delete(id);
    }
  };
}
