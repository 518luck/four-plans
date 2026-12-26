import type {
  LlmProviderHeader,
  QuitAdviceProtocol,
  ReasoningEffort,
} from "./contracts";

interface ReasoningOptions {
  levels: readonly ReasoningEffort[];
  defaultLevel: ReasoningEffort;
}

function openAiReasoningOptions(model: string): ReasoningOptions | undefined {
  // Pin known Chat Completions model families; "chat-latest", Codex and Pro variants have different capabilities.
  const id = model.replace(/^openai\//, "").replace(/-\d{4}-\d{2}-\d{2}$/, "");
  switch (id) {
    case "o1":
    case "o3":
    case "o3-mini":
    case "o4-mini":
      // Four Plans already sends low effort for these models.
      return { levels: ["low", "medium", "high"], defaultLevel: "low" };
    case "gpt-5":
    case "gpt-5-mini":
    case "gpt-5-nano":
      return {
        levels: ["minimal", "low", "medium", "high"],
        defaultLevel: "medium",
      };
    case "gpt-5.1":
      return {
        levels: ["none", "low", "medium", "high"],
        defaultLevel: "none",
      };
    case "gpt-5.2":
    case "gpt-5.4":
    case "gpt-5.4-mini":
    case "gpt-5.4-nano":
    case "gpt-5.5":
      return {
        levels: ["none", "low", "medium", "high", "xhigh"],
        defaultLevel: id === "gpt-5.5" ? "medium" : "none",
      };
    case "gpt-5.6":
    case "gpt-6-sol":
    case "gpt-6-luna":
    case "gpt-6.1-terra":
      return {
        levels: ["none", "low", "medium", "high", "xhigh", "max"],
        defaultLevel: "medium",
      };
    case "gpt-6-astra":
    case "gpt-6.1-sol":
    case "gpt-6.2-astra":
    case "gpt-6.2-sol":
      return {
        levels: ["low", "medium", "high", "xhigh", "max"],
        defaultLevel: "medium",
      };
  }
}

export function getReasoningOptions(
  protocol: QuitAdviceProtocol,
  model: string,
): ReasoningOptions | undefined {
  // https://api-docs.deepseek.com/guides/thinking_mode/
  if (
    [
      "deepseek-flash",
      "deepseek-v4-pro",
      "deepseek-v4-flash",
      "deepseek-v4-flash-vision-exp",
    ].includes(model)
  ) {
    return { levels: ["none", "low", "high", "max"], defaultLevel: "high" };
  }
  if (protocol === "openai") return openAiReasoningOptions(model);
  // https://platform.claude.com/docs/en/build-with-claude/effort
  if (
    ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"].includes(model)
  ) {
    return {
      levels: ["low", "medium", "high", "xhigh", "max"],
      defaultLevel: model === "claude-sonnet-5-5" ? "high" : "medium",
    };
  }
}

export function isOpenAiReasoningModel(model: string): boolean {
  return (
    /^(?:openai\/)?o\d+(?:-|$)/.test(model) ||
    openAiReasoningOptions(model) !== undefined
  );
}

export function sameLlmOrigin(first: string, second: string): boolean {
  try {
    const url = new URL(first);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.origin === new URL(second).origin
    );
  } catch {
    return false;
  }
}

export function providerProtocolHeaders(
  protocol: QuitAdviceProtocol | "doubao",
  apiKey: string,
  method: "GET" | "POST" = "POST",
) {
  const headers: Record<string, string> = {};
  if (protocol === "anthropic") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else if (protocol === "doubao") {
    headers["X-Api-Key"] = apiKey;
  } else {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (method === "POST") headers["Content-Type"] = "application/json";
  return headers;
}

// https://opencode.ai/docs/console/harnesses#sessions
export function openCodeGoHeaders(url: URL | null, sessionId?: string) {
  if (
    url?.origin !== "https://opencode.ai" ||
    !/^\/inference\/go(?:\/|$)/.test(url.pathname)
  )
    return;
  return [
    { name: "User-Agent", value: "four-plans/0.1.0" },
    { name: "x-opencode-session", value: sessionId ?? crypto.randomUUID() },
  ];
}

// Fetch owns routing and message framing. Provider-level headers, including
// User-Agent and the authentication fields, may override SDK defaults.
const transportHeaders = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "upgrade",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
]);

export function providerHeaderError(headers: readonly LlmProviderHeader[]) {
  const names = new Set<string>();
  for (const header of headers) {
    if (typeof header?.name !== "string" || !header.name.trim())
      return "请填写请求头名称";
    const { name, value } = header;
    if (value !== undefined && (typeof value !== "string" || !value.trim()))
      return "请填写请求头的值";
    if (value !== undefined && /\p{Cc}/u.test(value))
      return "请求头的值不能包含换行或控制字符";
    try {
      new Headers([[name, value ?? ""]]);
    } catch {
      return "请求头名称或值不符合 HTTP 格式";
    }
    const key = name.toLowerCase();
    if (transportHeaders.has(key)) return `请求头 ${name} 由系统管理`;
    if (names.has(key)) return `请求头 ${name} 重复，请只保留一项`;
    names.add(key);
  }
}

// The application owns message contents, tool permissions and response framing.
const managedFields = new Set([
  "model",
  "model_id",
  "messages",
  "input",
  "text",
  "voice",
  "system",
  "tools",
  "tool_choice",
  "functions",
  "function_call",
  "stream",
  "stream_options",
  "max_tokens",
  "max_completion_tokens",
  "max_output_tokens",
  "output_format",
  "response_format",
  "voice_setting",
  "audio_setting",
  "api_key",
  "authorization",
]);

export function extraBodyError(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return "额外请求体必须是 JSON 对象";
  for (const field of Object.keys(value)) {
    if (managedFields.has(field.toLowerCase()))
      return `额外请求体不能覆盖系统字段 ${field}`;
  }
}
