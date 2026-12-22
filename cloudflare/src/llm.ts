import {
  DOUBAO_SPEECH_ID,
  modelKind,
  nativeSpeechApi,
} from "../../shared/modelCatalog.mjs";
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
  sameLlmOrigin,
} from "../../shared/llmEndpoint.mjs";
import { tokenCounts, type ProviderUsage, type UsageReport } from "./llmUsage";
import { withCatalogWindows } from "./modelWindows";
import { randomToken } from "./auth";
import { bad, boolean, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
export type StoredLlmProvider = Omit<
  LlmProviderConfig,
  "hasApiKey" | "apiKeyMasked"
> & {
  apiKey: string;
};
type LlmConnection = Pick<StoredLlmProvider, "protocol" | "baseUrl" | "apiKey">;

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
  if (!Array.isArray(items)) bad("模型列表格式不正确");
  const models = normalizeModelOptions(items as unknown[], protocol);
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
  const entry: StoredLlmProvider = {
    id,
    name,
    protocol,
    baseUrl,
    defaultModel,
    models,
    apiKey: clearApiKey ? "" : apiKey,
  };
  let keySourceUrl: string | null = null;
  if (input.id !== undefined && !apiKey && !clearApiKey) {
    const saved = (await loadLlmProviders(db)).find((item) => item.id === id);
    if (saved && sameLlmOrigin(saved.baseUrl, baseUrl))
      keySourceUrl = saved.baseUrl;
  }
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
  const apiKey =
    text(input.apiKey, "").trim() ||
    (saved && sameLlmOrigin(saved.baseUrl, baseUrl) ? saved.apiKey : "");
  if (!apiKey) bad("请先填写 API Key");
  return {
    protocol,
    baseUrl,
    apiKey,
    model: text(input.model, "").trim() || saved?.defaultModel || "",
    savedModels: saved?.models,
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

function llmHeaders(protocol: QuitAdviceProtocol, apiKey: string): Headers {
  const headers = new Headers();
  if (protocol === "anthropic") {
    headers.set("x-api-key", apiKey);
    headers.set("anthropic-version", "2023-06-01");
  } else {
    headers.set("Authorization", `Bearer ${apiKey}`);
  }
  return headers;
}

export async function fetchAiModels(
  db: DB,
  input: Record<string, unknown>,
): Promise<QuitAdviceModelsResponse> {
  const { protocol, baseUrl, apiKey, savedModels } = await resolveLlmConnection(
    db,
    input,
  );
  const { url, fallbackPath } = normalizeModelsEndpoint(baseUrl, protocol);
  const signal = AbortSignal.timeout(8000);
  try {
    const options = { headers: llmHeaders(protocol, apiKey), signal };
    let response = await fetch(url, options);
    if (response.status === 404 && fallbackPath) {
      void response.body?.cancel().catch(() => {});
      url.pathname = fallbackPath;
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
      );
    }

    const data = (await response.json()) as
      { data?: unknown; models?: unknown } | unknown[] | null;
    const items = Array.isArray(data) ? data : (data?.data ?? data?.models);
    if (!Array.isArray(items)) {
      throw new HttpError(400, "模型列表接口返回的格式不正确", "ai_failed");
    }
    // Large catalogs such as OpenRouter can list a configured model past the cap.
    const limit = 200;
    if (items.length > limit && savedModels?.length) {
      const configured = new Set(savedModels.map(({ id }) => id));
      items.sort(
        (a, b) => Number(configured.has(b?.id)) - Number(configured.has(a?.id)),
      );
    }
    return {
      models: withCatalogWindows(
        baseUrl,
        normalizeModelOptions(items, protocol, limit),
      ),
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (signal.aborted) {
      throw new HttpError(400, "拉取模型列表超时，请稍后重试", "ai_failed");
    }
    if (error instanceof SyntaxError) {
      throw new HttpError(400, "模型列表接口返回的格式不正确", "ai_failed");
    }
    throw new HttpError(
      400,
      "无法连接模型列表接口，请检查模型 API 地址",
      "ai_failed",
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

function normalizeModelOptions(
  items: unknown[],
  protocol: QuitAdviceProtocol,
  max = Infinity,
): QuitAdviceModelOption[] {
  const models: QuitAdviceModelOption[] = [];
  const seen = new Set<string>();
  for (const item of items as ({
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
    const id =
      typeof item?.id === "string"
        ? item.id.trim()
        : typeof item?.name === "string" && item.name.startsWith("models/")
          ? item.name.slice("models/".length)
          : "";
    if (!id || seen.has(id)) continue;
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
    models.push(option);
    seen.add(id);
    if (models.length === max) break;
  }
  return models;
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
) {
  const { url } = normalizeModelsEndpoint(baseUrl, "anthropic");
  url.pathname += `/${encodeURIComponent(model)}`;
  const response = await fetch(url, { headers, signal, redirect: "manual" });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw new HttpError(
      502,
      `无法读取 Claude 模型的输出上限（HTTP ${response.status}）`,
      "ai_failed",
    );
  }
  const data = (await response.json().catch(() => null)) as {
    max_tokens?: unknown;
    max_output_tokens?: unknown;
  } | null;
  const limit = positiveTokenLimit(data?.max_tokens, data?.max_output_tokens);
  if (limit === undefined)
    throw new HttpError(502, "供应商未提供 Claude 模型的输出上限", "ai_failed");
  return limit;
}

function joinTextBlocks(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((block: { type?: unknown; text?: unknown } | null) =>
      block?.type === "text" && typeof block.text === "string"
        ? block.text
        : "",
    )
    .join("");
}

function readModelStream(
  body: ReadableStream,
  anthropic: boolean,
  signal: AbortSignal,
  onDelta: (text: string) => void,
  onUsage?: UsageReport,
  onThinking?: (text: string) => void,
  onProviderError?: (message: string) => void,
): Promise<string> {
  signal.throwIfAborted();
  const source = EventSource.from(body);
  return new Promise((resolve, reject) => {
    let reply = "";
    let usage: ProviderUsage | undefined;
    let reason: "stop" | "length" = "stop";
    function close() {
      signal.removeEventListener("abort", fail);
      source.close();
    }
    function fail() {
      close();
      reject(new HttpError(400, "模型回复流中断，请重试", "ai_failed"));
    }
    function finish() {
      close();
      onUsage?.(tokenCounts(usage, anthropic), reason);
      resolve(reply);
    }
    function receive(event: Event) {
      if (
        !(event instanceof MessageEvent) ||
        source.readyState === EventSource.CLOSED
      )
        return;
      if (!anthropic && event.data === "[DONE]") return finish();
      try {
        const data = JSON.parse(event.data) as {
          type?: string;
          error?: unknown;
          content_block?: { type?: string; text?: string };
          delta?: {
            type?: string;
            text?: string;
            thinking?: string;
            stop_reason?: string;
          };
          message?: { usage?: ProviderUsage };
          usage?: ProviderUsage;
          choices?: {
            delta?: { content?: unknown; reasoning_content?: string };
            finish_reason?: string;
            usage?: ProviderUsage;
          }[];
        };
        if (data.error || data.type === "error" || event.type === "error") {
          onProviderError?.(JSON.stringify(data.error ?? data));
          return fail();
        }
        // OpenAI may send usage in a separate trailer with no choices.
        if (
          anthropic
            ? data.delta?.stop_reason === "max_tokens"
            : data.choices?.[0]?.finish_reason === "length"
        )
          reason = "length";
        const thinking = anthropic
          ? data.delta?.type === "thinking_delta"
            ? data.delta.thinking
            : undefined
          : data.choices?.[0]?.delta?.reasoning_content;
        if (typeof thinking === "string" && thinking) onThinking?.(thinking);
        let delta: unknown;
        if (anthropic) {
          // Anthropic starts with input/cache and updates cumulative output.
          if (data.type === "message_start") usage = data.message?.usage;
          if (data.type === "message_delta" && data.usage) {
            const updates = Object.entries(data.usage).filter(
              ([, value]) => value != null,
            );
            usage = { ...usage, ...Object.fromEntries(updates) };
          }
          if (data.type === "message_stop") return finish();
          if (
            data.type === "content_block_start" &&
            data.content_block?.type === "text"
          ) {
            delta = data.content_block.text;
          } else if (
            data.type === "content_block_delta" &&
            data.delta?.type === "text_delta"
          ) {
            delta = data.delta.text;
          }
        } else {
          usage = data.usage ?? data.choices?.[0]?.usage ?? usage;
          const content = data.choices?.[0]?.delta?.content;
          delta =
            typeof content === "string" ? content : joinTextBlocks(content);
        }
        if (typeof delta === "string" && delta) {
          reply += delta;
          onDelta(delta);
        }
      } catch {
        fail();
      }
    }
    source.addEventListener("message", receive);
    if (anthropic) {
      source.addEventListener("message_start", receive);
      source.addEventListener("message_delta", receive);
      source.addEventListener("content_block_start", receive);
      source.addEventListener("content_block_delta", receive);
      source.addEventListener("message_stop", receive);
    }
    // The provider's error event and a transport EOF before the stop marker both fail the turn.
    source.addEventListener("error", (event) =>
      event instanceof MessageEvent ? receive(event) : fail(),
    );
    signal.addEventListener("abort", fail, { once: true });
  });
}

export function requestLlmText(
  provider: LlmConnection,
  model: string,
  {
    user,
    ...options
  }: {
    system: string;
    user: string;
    maxTokens?: number;
    maxOutputTokens?: number;
    reasoningEffort?: ReasoningEffort;
    temperature?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    onUsage?: UsageReport;
    onOptions?: (options: Record<string, string | number | boolean>) => void;
  },
): Promise<string> {
  return requestLlmMessages(provider, model, {
    ...options,
    messages: [{ role: "user", content: user }],
  });
}

export async function requestLlmMessages(
  provider: LlmConnection,
  model: string,
  {
    system,
    messages,
    maxTokens,
    maxOutputTokens,
    temperature,
    reasoningEffort,
    timeoutMs,
    signal: clientSignal,
    onDelta,
    onThinking,
    onProviderError,
    requireComplete,
    onUsage,
    onOptions,
  }: {
    system: string;
    messages: { role: "user" | "assistant"; content: string }[];
    maxTokens?: number;
    maxOutputTokens?: number;
    temperature?: number;
    reasoningEffort?: ReasoningEffort;
    timeoutMs?: number;
    signal?: AbortSignal;
    onDelta?: (text: string) => void;
    onThinking?: (text: string) => void;
    onProviderError?: (message: string) => void;
    requireComplete?: boolean;
    onUsage?: UsageReport;
    onOptions?: (options: Record<string, string | number | boolean>) => void;
  },
): Promise<string> {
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
  const headers = llmHeaders(provider.protocol, provider.apiKey);
  headers.set("Content-Type", "application/json");
  if (onDelta) headers.set("Accept", "text/event-stream");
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
            )),
          system,
          messages,
          ...effortParams,
        }
      : {
          model,
          ...(onDelta &&
            onUsage && { stream_options: { include_usage: true } }),
          ...(reasoningModel
            ? { max_completion_tokens: outputTokens }
            : { max_tokens: outputTokens, temperature }),
          ...effortParams,
          messages: [
            { role: reasoningModel ? "developer" : "system", content: system },
            ...messages,
          ],
        };
    if (onOptions) {
      const options: Record<string, string | number | boolean> = {
        protocol: provider.protocol,
        timeoutMs: timeoutMs ?? (reasoningModel ? 45000 : 8000),
        stream: Boolean(onDelta),
      };
      for (const [key, value] of Object.entries(body)) {
        if (
          [
            "max_tokens",
            "max_completion_tokens",
            "temperature",
            "reasoning_effort",
          ].includes(key) &&
          (typeof value === "string" || typeof value === "number")
        )
          options[key] = value;
      }
      if (effortParams.thinking) options.thinking = effortParams.thinking.type;
      if (effortParams.output_config)
        options.effort = effortParams.output_config.effort;
      onOptions(options);
    }
    response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(onDelta ? { ...body, stream: true } : body),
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
    );
  }

  if (!response.ok) {
    if (onProviderError && [400, 413, 422].includes(response.status)) {
      onProviderError(
        `${response.status} ${await response.text().catch(() => "")}`,
      );
    } else void response.body?.cancel().catch(() => {});
    throw new HttpError(
      400,
      `模型接口返回错误（HTTP ${response.status}）`,
      "ai_failed",
    );
  }

  let reply = "";
  try {
    if (onDelta) {
      if (response.body)
        reply = (
          await readModelStream(
            response.body,
            anthropic,
            signal,
            onDelta,
            onUsage,
            onThinking,
            onProviderError,
          )
        ).trim();
    } else {
      const data = (await response.json().catch(() => null)) as {
        error?: unknown;
        content?: unknown;
        usage?: ProviderUsage;
        stop_reason?: string;
        choices?: Array<{
          finish_reason?: string;
          message?: { content?: unknown };
          usage?: ProviderUsage;
        }>;
      } | null;
      if (data?.error) onProviderError?.(JSON.stringify(data.error));
      const limited =
        data?.stop_reason === "max_tokens" ||
        data?.choices?.[0]?.finish_reason === "length";
      onUsage?.(
        tokenCounts(data?.usage ?? data?.choices?.[0]?.usage, anthropic),
        limited ? "length" : "stop",
      );
      if (requireComplete && limited)
        throw new HttpError(400, "模型输出达到上限，摘要不完整", "ai_failed");
      const content = anthropic
        ? data?.content
        : data?.choices?.[0]?.message?.content;
      reply = (
        !anthropic && typeof content === "string"
          ? content
          : joinTextBlocks(content)
      ).trim();
    }
  } finally {
    if (clientSignal?.aborted)
      throw new HttpError(499, "已停止生成", "cancelled");
    if (timeout.aborted)
      throw new HttpError(400, "模型请求超时，请稍后重试", "ai_failed");
  }
  if (!reply) throw new HttpError(400, "模型未返回有效文本", "ai_empty");
  return reply;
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
