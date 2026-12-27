import {
  DOUBAO_SPEECH_ID,
  modelKind,
  nativeSpeechApi,
} from "../../shared/modelCatalog.mjs";
import { customModelError } from "../../shared/customModel.mjs";
import type {
  LlmProviderConfig,
  QuitAdviceModelOption,
  QuitAdviceModelsResponse,
  QuitAdviceProtocol,
  ReasoningEffort,
} from "../../shared/contracts";
import {
  getReasoningOptions,
  isOpenAiReasoningModel,
  openCodeGoHeaders,
  providerProtocolHeaders,
  sameLlmOrigin,
} from "../../shared/llmEndpoint.mjs";
import { withCatalogWindows } from "./modelWindows";
import {
  applyProviderHeaders,
  mergeProviderBody,
  providerSecrets,
  resolveExtraBody,
  resolveProviderHeaders,
  type ProviderHeader,
} from "./llmHeaders";
import { readUpstreamJson, upstreamDetails, upstreamError } from "./upstream";
import { randomToken } from "./auth";
import { bad, boolean, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
export type StoredLlmProvider = Omit<
  LlmProviderConfig,
  "hasApiKey" | "apiKeyMasked" | "headers"
> & {
  apiKey: string;
  headers?: ProviderHeader[];
};
type LlmConnection = Pick<
  StoredLlmProvider,
  "protocol" | "baseUrl" | "apiKey" | "headers" | "extraBody"
>;

export async function loadLlmProviders(db: DB): Promise<StoredLlmProvider[]> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = 'llm_providers'")
    .first<string>("value");
  return value ? JSON.parse(value) : [];
}

export function openAiCompatibility(model: string) {
  const reasoningModel = isOpenAiReasoningModel(model);
  const deepSeek = model.startsWith("deepseek-");
  return {
    maxTokensField: reasoningModel ? "max_completion_tokens" : "max_tokens",
    supportsDeveloperRole: reasoningModel,
    supportsStore: false,
    supportsUsageInStreaming: true,
    ...(deepSeek && {
      thinkingFormat: "deepseek" as const,
      requiresReasoningContentOnAssistantMessages: true,
    }),
  } as const;
}

export async function requireLlmProvider(
  db: DB,
  selection: { providerId: string; model: string },
  kind: "text" | "speech" = "text",
) {
  return selectLlmProvider(await loadLlmProviders(db), selection, kind);
}

export function selectLlmProvider(
  providers: StoredLlmProvider[],
  { providerId, model }: { providerId: string; model: string },
  kind: "text" | "speech" = "text",
) {
  if (!providerId || !model) bad("请先选择一个已配置的模型");
  if (model.length > 256 || /[\s\p{Cc}]/u.test(model))
    bad("模型 ID 格式不正确");
  const provider = providers.find(({ id }) => id === providerId);
  if (!provider?.apiKey || !provider.baseUrl)
    throw new HttpError(400, "请选择已配置 API Key 的模型供应商");
  const entry = provider.models.find((option) => option.id === model);
  const actualKind = modelKind(entry ?? { id: model });
  if (
    kind === "text" &&
    (actualKind !== "text" || provider.id === DOUBAO_SPEECH_ID)
  )
    bad("请选择文本模型");
  if (
    kind === "speech" &&
    (actualKind === "other" ||
      (model === provider.defaultModel && actualKind === "text"))
  )
    bad("请选择语音合成模型");
  return provider;
}

export function toPublicLlmProvider({
  apiKey,
  headers,
  ...provider
}: StoredLlmProvider): LlmProviderConfig {
  return {
    ...provider,
    models: withCatalogWindows(provider.baseUrl, provider.models),
    defaultModel:
      modelKind(
        provider.models.find((m) => m.id === provider.defaultModel) ?? {
          id: provider.defaultModel,
        },
      ) === "text"
        ? provider.defaultModel
        : (provider.models.find((m) => modelKind(m) === "text")?.id ?? ""),
    hasApiKey: Boolean(apiKey),
    apiKeyMasked: apiKey ? maskApiKey(apiKey) : undefined,
    headers: headers?.map(({ name, value }) =>
      name.toLowerCase() === "user-agent" ? { name, value } : { name },
    ),
  };
}

export async function saveLlmProvider(
  db: DB,
  input: Record<string, unknown>,
  stamp: string,
) {
  const id = input.id === undefined ? randomToken(16) : text(input.id).trim();
  const name = text(input.name).trim();
  const protocol = parseProtocol(input.protocol);
  const baseUrl = text(input.baseUrl, "").trim();
  const defaultModel = text(input.defaultModel, "").trim();
  const apiKey = text(input.apiKey, "").trim();
  const clearApiKey =
    input.clearApiKey === undefined ? false : boolean(input.clearApiKey);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) bad("供应商 ID 格式不正确");
  if (!name) bad("请填写供应商名称");
  if (!baseUrl) bad("请填写模型 API 地址");
  normalizeAdviceEndpoint(baseUrl, protocol);
  if (
    id === DOUBAO_SPEECH_ID &&
    (protocol !== "openai" ||
      defaultModel ||
      nativeSpeechApi({ id, baseUrl }) !== "doubao")
  )
    bad("豆包语音需使用官方语音地址及语音模型");

  const items = input.models ?? [];
  if (!Array.isArray(items)) return bad("模型列表格式不正确");
  const models = normalizeModelOptions(items, protocol, "settings");
  if (defaultModel && !models.some((model) => model.id === defaultModel)) {
    models.unshift({ id: defaultModel });
  }

  if (
    defaultModel &&
    modelKind(models.find((m) => m.id === defaultModel)!) !== "text"
  )
    bad("默认聊天模型需为文本模型");
  if (protocol !== "openai" && models.some((m) => modelKind(m) === "speech"))
    bad("语音合成需要 OpenAI 兼容接口");
  const saved =
    input.id === undefined
      ? undefined
      : (await loadLlmProviders(db)).find((item) => item.id === id);
  const reusable =
    saved && sameLlmOrigin(saved.baseUrl, baseUrl) ? saved : undefined;
  const entry: StoredLlmProvider = {
    id,
    name,
    protocol,
    baseUrl,
    defaultModel,
    models,
    apiKey: clearApiKey ? "" : apiKey,
    headers: resolveProviderHeaders(input.headers, reusable?.headers),
    extraBody: resolveExtraBody(input.extraBody, reusable?.extraBody),
  };
  const keySourceUrl =
    !apiKey && !clearApiKey ? (reusable?.baseUrl ?? null) : null;
  // Only retain a key if its endpoint still matches the one we checked.
  const value = await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at)
     VALUES ('llm_providers', json_array(json(?1)), ?2)
     ON CONFLICT(key) DO UPDATE SET
       value = COALESCE(
         (SELECT json_set(settings.value, '$[' || entry.key || ']',
            json_set(json(?1), '$.apiKey',
              CASE WHEN json_extract(entry.value, '$.baseUrl') = ?3
                THEN json_extract(entry.value, '$.apiKey')
                ELSE json_extract(?1, '$.apiKey')
              END))
          FROM json_each(settings.value) AS entry
          WHERE json_extract(entry.value, '$.id') = ?4),
         json_insert(settings.value, '$[#]', json(?1))
       ),
       updated_at = excluded.updated_at
     RETURNING value`,
    )
    .bind(JSON.stringify(entry), stamp, keySourceUrl, id)
    .first<string>("value");
  const providers: StoredLlmProvider[] = JSON.parse(value!);
  return {
    provider: toPublicLlmProvider(
      providers.find((provider) => provider.id === id)!,
    ),
    providers: providers.map(toPublicLlmProvider),
  };
}

export async function deleteLlmProvider(
  db: DB,
  id: string,
): Promise<StoredLlmProvider[]> {
  const value = await db
    .prepare(
      `UPDATE settings SET
       value = (SELECT json_group_array(json(entry.value)) FROM json_each(settings.value) AS entry
                WHERE json_extract(entry.value, '$.id') != ?),
       updated_at = ?
     WHERE key = 'llm_providers'
     RETURNING value`,
    )
    .bind(id, new Date().toISOString())
    .first<string>("value");
  return value ? JSON.parse(value) : [];
}

export async function resolveLlmConnection(
  db: DB,
  input: Record<string, unknown>,
) {
  const providerId = text(input.providerId, "").trim();
  const saved = providerId
    ? (await loadLlmProviders(db)).find(
        (provider) => provider.id === providerId,
      )
    : undefined;
  if (providerId && !saved)
    throw new HttpError(404, "模型供应商配置不存在", "not_found");
  if (providerId === DOUBAO_SPEECH_ID) bad("请在玩偶设置中试听豆包语音");

  const protocol = parseProtocol(input.protocol, saved?.protocol);
  const baseUrl = text(input.baseUrl, saved?.baseUrl ?? "").trim();
  if (!baseUrl) bad("请先填写模型 API 地址");
  parseEndpointUrl(baseUrl);
  const reusable =
    saved && sameLlmOrigin(saved.baseUrl, baseUrl) ? saved : undefined;
  const apiKey = text(input.apiKey, "").trim() || reusable?.apiKey;
  if (!apiKey) return bad("请先填写 API Key");
  return {
    protocol,
    baseUrl,
    apiKey,
    headers: resolveProviderHeaders(input.headers, reusable?.headers),
    extraBody: resolveExtraBody(input.extraBody, reusable?.extraBody),
    model: text(input.model, "").trim() || saved?.defaultModel || "",
  };
}

export async function testLlmProvider(
  connection: LlmConnection & { model: string },
) {
  const { model } = connection;
  if (!model) bad("请先填写默认模型");
  return requestLlmText(connection, model, {
    system: "你正在参与模型连通性测试。",
    user: "请用一句简短的话回复。",
    maxTokens: 64,
  });
}

function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "****";
  return `${key.slice(0, 3)}****${key.slice(-4)}`;
}

const OPENAI_VERSIONED_PATH = /\/(?:v\d+(?:beta)?|openai)$/;
const ANTHROPIC_VERSIONED_PATH = /\/v\d+$/;

function parseEndpointUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new HttpError(400, "请填写有效的模型 API 地址");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError(400, "模型 API 地址仅支持 http 或 https");
  }
  return parsed;
}

function normalizeEndpoint(
  path: string,
  suffix: string,
  versionedPath: RegExp,
): string {
  return path.endsWith(suffix)
    ? path
    : `${path}${versionedPath.test(path) ? "" : "/v1"}${suffix}`;
}

export function normalizeAdviceEndpoint(
  rawUrl: string,
  protocol: QuitAdviceProtocol,
): string {
  const url = parseEndpointUrl(rawUrl);
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname =
    protocol === "anthropic"
      ? normalizeEndpoint(path, "/messages", ANTHROPIC_VERSIONED_PATH)
      : normalizeEndpoint(path, "/chat/completions", OPENAI_VERSIONED_PATH);
  return url.toString();
}

export function speechEndpoint(baseUrl: string) {
  const url = parseEndpointUrl(baseUrl);
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = path.endsWith("/chat/completions")
    ? path.replace(/\/chat\/completions$/, "/audio/speech")
    : normalizeEndpoint(path, "/audio/speech", OPENAI_VERSIONED_PATH);
  return url.toString();
}

function normalizeModelsEndpoint(rawUrl: string, protocol: QuitAdviceProtocol) {
  const url = parseEndpointUrl(rawUrl);
  const originalPath = url.pathname.replace(/\/+$/, "");
  const path = originalPath.replace(/\/(?:chat\/completions|messages)$/, "");
  if (
    protocol === "openai" &&
    url.origin === "https://api.deepseek.com" &&
    (path === "" || path === "/v1")
  ) {
    url.pathname = "/models";
    return { url, fallbackPath: "/v1/models" };
  }
  url.pathname = normalizeEndpoint(
    path,
    "/models",
    protocol === "anthropic" ? ANTHROPIC_VERSIONED_PATH : OPENAI_VERSIONED_PATH,
  );
  const fallbackPath =
    protocol === "openai" &&
    !originalPath.includes("/chat/completions") &&
    url.pathname === `${path}/v1/models`
      ? `${path}/models`
      : undefined;
  return { url, fallbackPath };
}

function llmHeaders(
  { protocol, apiKey, headers: custom }: LlmConnection,
  chatEndpoint?: string,
) {
  const headers = new Headers(
    providerProtocolHeaders(protocol, apiKey, chatEndpoint ? "POST" : "GET"),
  );
  if (chatEndpoint)
    applyProviderHeaders(headers, openCodeGoHeaders(new URL(chatEndpoint)));
  return applyProviderHeaders(headers, custom);
}

export async function fetchAiModels(
  db: DB,
  input: Record<string, unknown>,
): Promise<QuitAdviceModelsResponse> {
  const connection = await resolveLlmConnection(db, input);
  const { protocol, baseUrl } = connection;
  const { url, fallbackPath } = normalizeModelsEndpoint(baseUrl, protocol);
  const signal = AbortSignal.timeout(8000);
  const secrets = providerSecrets(connection);
  let response: Response | undefined;
  try {
    const options: RequestInit = {
      headers: llmHeaders(connection),
      signal,
      redirect: connection.headers ? "manual" : "follow",
    };
    response = await fetch(url, options);
    if (response.status === 404 && fallbackPath) {
      void response.body?.cancel().catch(() => {});
      url.pathname = fallbackPath;
      response = undefined;
      response = await fetch(url, options);
    }
    if (!response.ok) {
      const status = response.status;
      const detail =
        status === 401 || status === 403
          ? "，请检查 API Key 和访问权限"
          : status === 404
            ? "，请确认供应商支持模型列表接口"
            : "";
      throw new HttpError(
        400,
        `模型列表接口返回错误（HTTP ${status}）${detail}`,
        "ai_failed",
        {
          ...(await upstreamError(response, secrets)),
          reason: "http_error",
          secrets,
        },
      );
    }

    const { data, raw } = await readUpstreamJson<
      { data?: unknown; models?: unknown } | unknown[] | null
    >(response, 400, "模型列表接口返回的格式不正确", "ai_failed", secrets);
    const items = Array.isArray(data) ? data : (data?.data ?? data?.models);
    if (!Array.isArray(items)) {
      throw new HttpError(400, "模型列表接口返回的格式不正确", "ai_failed", {
        ...upstreamDetails(response, raw, secrets),
        reason: "invalid_model_list",
      });
    }
    return {
      models: withCatalogWindows(
        baseUrl,
        normalizeModelOptions(items, protocol, "upstream"),
      ),
    };
  } catch (error) {
    if (error instanceof HttpError && !signal.aborted) throw error;
    throw new HttpError(
      400,
      signal.aborted
        ? "拉取模型列表超时，请稍后重试"
        : "无法连接模型列表接口，请检查模型 API 地址",
      "ai_failed",
      {
        ...(response && upstreamDetails(response, undefined, secrets)),
        reason: signal.aborted
          ? "timeout"
          : response
            ? "read_failed"
            : "request_failed",
        cause: error,
        secrets,
      },
    );
  }
}

function parseProtocol(
  value: unknown,
  fallback: QuitAdviceProtocol = "openai",
): QuitAdviceProtocol {
  if (value === undefined) return fallback;
  if (value === "openai" || value === "anthropic") return value;
  throw new HttpError(400, "请选择有效的模型接口协议");
}

function savedCustomModel(item: QuitAdviceModelOption): QuitAdviceModelOption {
  if (item.custom !== true) bad("自定义模型标记不正确");
  const error = customModelError(item);
  if (error) bad(error.message);
  return {
    id: item.id,
    custom: true,
    label: item.label?.trim() || undefined,
    contextWindow: item.contextWindow,
    maxOutputTokens: item.maxOutputTokens,
    maxImages: item.maxImages,
    maxImageDimension: item.maxImageDimension,
    compactionThreshold: item.compactionThreshold,
  };
}

function normalizeModelOptions(
  items: unknown[],
  protocol: QuitAdviceProtocol,
  source: "settings" | "upstream",
): QuitAdviceModelOption[] {
  const models = new Map<string, QuitAdviceModelOption>();
  for (const item of items as ({
    custom?: unknown;
    maxImages?: unknown;
    maxImageDimension?: unknown;
    compactionThreshold?: unknown;
    id?: unknown;
    label?: unknown;
    kind?: unknown;
    type?: unknown;
    sub_type?: unknown;
    display_name?: unknown;
    displayName?: unknown;
    name?: unknown;
    contextWindow?: unknown;
    context_window?: unknown;
    context_length?: unknown;
    max_context_length?: unknown;
    max_context_tokens?: unknown;
    inputTokenLimit?: unknown;
    outputTokenLimit?: unknown;
    max_input_tokens?: unknown;
    maxOutputTokens?: unknown;
    max_output_tokens?: unknown;
    max_tokens?: unknown;
    top_provider?: {
      context_length?: unknown;
      max_completion_tokens?: unknown;
    };
  } | null)[]) {
    // Only the user's settings can mark a model as custom or set request limits.
    if (
      source === "settings" &&
      item &&
      (item.custom !== undefined ||
        item.maxImages !== undefined ||
        item.maxImageDimension !== undefined ||
        item.compactionThreshold !== undefined)
    ) {
      const model = savedCustomModel(item as QuitAdviceModelOption);
      if (models.has(model.id)) bad("模型 ID 已存在");
      models.set(model.id, model);
      continue;
    }
    const id =
      typeof item?.id === "string"
        ? item.id.trim()
        : typeof item?.name === "string" && item.name.startsWith("models/")
          ? item.name.slice("models/".length)
          : "";
    if (models.get(id)?.custom) bad("模型 ID 已存在");
    if (!id || models.has(id)) continue;
    const label = [
      item?.label,
      item?.display_name,
      item?.displayName,
      item?.id ? item.name : undefined,
    ]
      .map((value) => (typeof value === "string" ? value.trim() : ""))
      .find((value) => value && value !== id);
    const option: QuitAdviceModelOption = label ? { id, label } : { id };
    const modality = String(item?.sub_type ?? item?.type ?? "").toLowerCase();
    if (
      item?.kind === "other" ||
      ["speech-to-text", "asr", "embedding", "rerank"].includes(modality)
    )
      option.kind = "other";
    else if (
      item?.kind === "speech" ||
      ["tts", "text-to-speech"].includes(modality) ||
      modelKind(option) === "speech"
    )
      option.kind = "speech";
    if (modelKind(option) === "text") {
      const contextWindow = positiveTokenLimit(
        item?.contextWindow,
        item?.context_window,
        item?.context_length,
        item?.max_context_length,
        item?.max_context_tokens,
        item?.top_provider?.context_length,
      );
      const inputTokenLimit = positiveTokenLimit(
        item?.inputTokenLimit,
        item?.max_input_tokens,
      );
      const maxOutputTokens = positiveTokenLimit(
        item?.maxOutputTokens,
        item?.outputTokenLimit,
        item?.max_output_tokens,
        protocol === "anthropic" ? item?.max_tokens : undefined,
        item?.top_provider?.max_completion_tokens,
      );
      if (contextWindow !== undefined) option.contextWindow = contextWindow;
      if (inputTokenLimit !== undefined)
        option.inputTokenLimit = inputTokenLimit;
      if (maxOutputTokens !== undefined)
        option.maxOutputTokens = maxOutputTokens;
    }
    models.set(id, option);
  }
  return [...models.values()];
}

function positiveTokenLimit(...values: unknown[]): number | undefined {
  return values.find(
    (value): value is number =>
      typeof value === "number" && Number.isSafeInteger(value) && value > 0,
  );
}

async function fetchAnthropicOutputLimit(
  baseUrl: string,
  model: string,
  headers: Headers,
  signal: AbortSignal,
  secrets: readonly string[],
) {
  const { url } = normalizeModelsEndpoint(baseUrl, "anthropic");
  url.pathname += `/${encodeURIComponent(model)}`;
  const response = await fetch(url, { headers, signal, redirect: "manual" });
  if (!response.ok) {
    throw new HttpError(
      502,
      `无法读取 Claude 模型的输出上限（HTTP ${response.status}）`,
      "ai_failed",
      {
        ...(await upstreamError(response, secrets)),
        reason: "model_limit_http_error",
        secrets,
      },
    );
  }
  const missingLimit = "供应商未提供 Claude 模型的输出上限";
  const { data, raw } = await readUpstreamJson<{
    max_tokens?: unknown;
    max_output_tokens?: unknown;
  } | null>(response, 502, missingLimit, "ai_failed", secrets, "model_limit_");
  const limit = positiveTokenLimit(data?.max_tokens, data?.max_output_tokens);
  if (limit === undefined)
    throw new HttpError(502, missingLimit, "ai_failed", {
      ...upstreamDetails(response, raw, secrets),
      reason: "missing_model_limit",
    });
  return limit;
}

export function joinTextBlocks(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((block: { type?: unknown; text?: unknown } | null) =>
      block?.type === "text" && typeof block.text === "string"
        ? block.text
        : "",
    )
    .join("");
}

export async function requestLlmText(
  provider: LlmConnection,
  model: string,
  {
    system,
    user,
    privateInputs = [],
    maxTokens,
    maxOutputTokens,
    temperature,
    reasoningEffort,
    timeoutMs,
    signal: clientSignal,
  }: {
    system: string;
    user: string;
    privateInputs?: readonly string[];
    maxTokens?: number;
    maxOutputTokens?: number;
    temperature?: number;
    reasoningEffort?: ReasoningEffort;
    timeoutMs?: number;
    signal?: AbortSignal;
  },
): Promise<string> {
  const messages = [{ role: "user", content: user }];
  const endpoint = normalizeAdviceEndpoint(provider.baseUrl, provider.protocol);
  const anthropic = provider.protocol === "anthropic";
  const reasoningModel = !anthropic && isOpenAiReasoningModel(model);
  const outputTokens =
    maxTokens === undefined
      ? undefined
      : llmOutputTokens(provider.protocol, model, maxTokens, maxOutputTokens);
  const effort =
    reasoningEffort ??
    getReasoningOptions(provider.protocol, model)?.defaultLevel ??
    (reasoningModel ? "low" : undefined);
  const effortParams =
    model.startsWith("deepseek-") && effort === "none"
      ? { thinking: { type: "disabled" } }
      : anthropic && effort
        ? { output_config: { effort } }
        : { reasoning_effort: effort };
  const headers = llmHeaders(provider, endpoint);
  const secrets = [
    ...providerSecrets(provider),
    system,
    user,
    ...privateInputs,
  ];
  const timeout = AbortSignal.timeout(
    timeoutMs ?? (reasoningModel ? 45_000 : 8_000),
  );
  const signal = clientSignal
    ? AbortSignal.any([clientSignal, timeout])
    : timeout;
  let response: Response;
  try {
    const body = anthropic
      ? {
          model,
          max_tokens:
            outputTokens ??
            maxOutputTokens ??
            (await fetchAnthropicOutputLimit(
              provider.baseUrl,
              model,
              headers,
              signal,
              secrets,
            )),
          system,
          messages,
          ...effortParams,
        }
      : {
          model,
          ...(reasoningModel
            ? { max_completion_tokens: outputTokens }
            : { max_tokens: outputTokens, temperature }),
          ...effortParams,
          messages: [
            { role: reasoningModel ? "developer" : "system", content: system },
            ...messages,
          ],
        };
    response = await fetch(endpoint, {
      method: "POST",
      redirect: provider.headers || provider.extraBody ? "manual" : "follow",
      headers,
      body: JSON.stringify(mergeProviderBody(body, provider.extraBody)),
      signal,
    });
  } catch (error) {
    if (clientSignal?.aborted)
      throw new HttpError(499, "已停止生成", "cancelled");
    if (error instanceof HttpError && !timeout.aborted) throw error;
    throw new HttpError(
      400,
      timeout.aborted
        ? "模型请求超时，请稍后重试"
        : "无法连接模型接口，请检查模型 API 地址",
      "ai_failed",
      {
        reason: timeout.aborted ? "timeout" : "request_failed",
        cause: error,
        secrets,
      },
    );
  }

  if (!response.ok) {
    throw new HttpError(
      400,
      `模型接口返回错误（HTTP ${response.status}）`,
      "ai_failed",
      {
        ...(await upstreamError(response, secrets)),
        reason: "http_error",
        secrets,
      },
    );
  }

  try {
    const { data, raw } = await readUpstreamJson<{
      content?: unknown;
      stop_reason?: string;
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: unknown; tool_calls?: unknown[] };
      }>;
    } | null>(response, 400, "模型未返回有效文本", "ai_empty", secrets);
    const choice = data?.choices?.[0];
    const reason = anthropic ? data?.stop_reason : choice?.finish_reason;
    const content = anthropic ? data?.content : choice?.message?.content;
    // Gateways may omit the stop reason even when the reply asks to run a tool.
    const callsTool = anthropic
      ? Array.isArray(content) &&
        content.some((block) => block?.type === "tool_use")
      : Boolean(choice?.message?.tool_calls?.length);
    const complete =
      reason == null ||
      (anthropic
        ? reason === "end_turn" || reason === "stop_sequence"
        : reason === "stop");
    if (callsTool || !complete)
      throw new HttpError(400, "模型未能完整生成文本", "ai_failed", {
        ...upstreamDetails(response, raw, secrets),
        reason: "incomplete_reply",
      });
    const reply = (
      !anthropic && typeof content === "string"
        ? content
        : joinTextBlocks(content)
    ).trim();
    if (!reply)
      throw new HttpError(400, "模型未返回有效文本", "ai_empty", {
        ...upstreamDetails(response, raw, secrets),
        reason: "empty_reply",
      });
    return reply;
  } finally {
    if (clientSignal?.aborted)
      throw new HttpError(499, "已停止生成", "cancelled");
    if (timeout.aborted)
      throw new HttpError(400, "模型请求超时，请稍后重试", "ai_failed", {
        ...upstreamDetails(response, undefined, secrets),
        reason: "timeout",
        cause: timeout.reason,
      });
  }
}

export function llmOutputTokens(
  protocol: QuitAdviceProtocol,
  model: string,
  maxTokens: number,
  maxOutputTokens = Infinity,
) {
  // Completion tokens include both reasoning and the visible reply.
  const reasoningTokens =
    protocol === "openai" && isOpenAiReasoningModel(model) ? 2048 : 0;
  return Math.min(maxOutputTokens, maxTokens + reasoningTokens);
}
