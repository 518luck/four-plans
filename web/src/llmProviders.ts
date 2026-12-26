import {
  DOUBAO_SPEECH_ID,
  DOUBAO_SPEECH_ORIGIN,
  modelKind,
  nativeSpeechApi,
  speechModels,
} from "../../shared/modelCatalog.mts";
import {
  openCodeGoHeaders,
  providerProtocolHeaders,
} from "../../shared/llmEndpoint.mts";
import type {
  LlmProviderConfig,
  LlmProviderHeader,
  QuitAdviceModelOption,
  QuitAdviceProtocol,
} from "../../shared/contracts";

export function automaticHeaders(
  provider: Pick<LlmProviderConfig, "id" | "baseUrl" | "protocol">,
  kind: "text" | "speech",
) {
  const protocol =
    kind === "speech" && nativeSpeechApi(provider) === "doubao"
      ? "doubao"
      : provider.protocol;
  const go =
    kind === "text"
      ? openCodeGoHeaders(URL.parse(provider.baseUrl), "按会话自动生成")
      : undefined;
  // These values are input placeholders only. The Worker supplies the credentials.
  const headers = providerProtocolHeaders(protocol, "<API Key>");
  return [
    ...(go ?? []),
    ...Object.entries(headers).map(([name, value]) => ({ name, value })),
  ];
}

export function providerHeaderDraft(saved?: LlmProviderConfig) {
  const headers: LlmProviderHeader[] = [];
  const overrides = new Map<string, LlmProviderHeader>();
  if (saved?.headers) {
    const defaults = automaticHeaders(
      saved,
      saved.id === DOUBAO_SPEECH_ID ? "speech" : "text",
    );
    for (const header of saved.headers) {
      const key = header.name.toLowerCase();
      if (defaults.some(({ name }) => name.toLowerCase() === key))
        overrides.set(key, header);
      else headers.push({ name: header.name });
    }
  }
  return { headers, overrides };
}

export function matchesModel(
  { id, label }: QuitAdviceModelOption,
  query: string,
) {
  return (
    id.toLowerCase().includes(query) || !!label?.toLowerCase().includes(query)
  );
}

export function getTestModelOptions(
  models: QuitAdviceModelOption[],
  search: string,
  selectedId?: string,
) {
  const query = search.trim().toLowerCase();
  const textOptions = models.filter((m) => modelKind(m) === "text");
  const visibleTextOptions = textOptions.filter((m) => matchesModel(m, query));
  const testModel =
    visibleTextOptions.find((m) => m.id === selectedId) ??
    visibleTextOptions[0];
  return { textOptions, visibleTextOptions, testModel };
}

export function mergeProviderModels(
  current: QuitAdviceModelOption[],
  fetched: QuitAdviceModelOption[],
  keepAll: boolean,
  defaultId?: string,
) {
  const merged = new Map(
    current
      .filter(
        (m) =>
          keepAll ||
          m.custom ||
          modelKind(m) === "speech" ||
          m.id === defaultId,
      )
      .map((m) => [m.id, m]),
  );
  for (const model of fetched) {
    const existing = merged.get(model.id);
    if (!existing?.custom && existing?.kind !== "speech")
      merged.set(model.id, model);
  }
  return [...merged.values()];
}

export function parseModelTokens(value: string) {
  const text = value.trim();
  if (!text) return;
  const match = /^(\d+)([km]?)$/i.exec(text);
  if (!match) return NaN;
  const unit = match[2].toUpperCase();
  return Number(match[1]) * (unit === "M" ? 1000000 : unit === "K" ? 1000 : 1);
}

export function modelTokensText(value?: number) {
  if (value === undefined) return "";
  if (value % 1000000 === 0) return value / 1000000 + "M";
  if (value % 1000 === 0) return value / 1000 + "K";
  return String(value);
}

export function isConfiguredProvider(provider: LlmProviderConfig): boolean {
  return Boolean(provider.baseUrl && provider.hasApiKey);
}

export function defaultTextModel(provider?: LlmProviderConfig) {
  if (!provider) return "";
  const { models, defaultModel } = provider;
  const preferred = models.find((m) => m.id === defaultModel) ?? {
    id: defaultModel,
  };
  if (defaultModel && modelKind(preferred) === "text") return defaultModel;
  return models.find((m) => modelKind(m) === "text")?.id ?? "";
}

export function isTextProvider(provider: LlmProviderConfig) {
  return (
    provider.id !== DOUBAO_SPEECH_ID &&
    isConfiguredProvider(provider) &&
    (Boolean(defaultTextModel(provider)) ||
      (!provider.models.length && !speechModels(provider).length))
  );
}

export interface LlmProviderPreset {
  id: string;
  name: string;
  protocol: QuitAdviceProtocol;
  baseUrl: string;
  defaultModel: string;
  models: readonly string[];
  subscription?: {
    label: string;
    baseUrl: string;
    hint: string;
    models?: readonly string[];
    separateKey?: boolean;
  };
}

// The saved address is the source of truth, including when it was edited by hand.
export function providerBilling(
  preset: LlmProviderPreset | undefined,
  baseUrl: string,
) {
  if (!preset?.subscription) return;
  const { subscription } = preset;
  const url = URL.parse(baseUrl);
  const address = url?.href
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/, "");
  const items = [
    { value: preset.baseUrl, label: "按量付费" },
    { value: subscription.baseUrl, label: subscription.label },
  ];
  const value = items.find((item) => item.value === address)?.value;
  return {
    value: value ?? "custom",
    items: value
      ? items
      : [...items, { value: "custom", label: "自定义地址", disabled: true }],
    subscribed: value === subscription.baseUrl,
  };
}

export const LLM_PROTOCOL_LABELS: Record<QuitAdviceProtocol, string> = {
  openai: "OpenAI 兼容",
  anthropic: "Anthropic 原生",
};

export const LLM_PROVIDERS: readonly LlmProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    protocol: "openai",
    baseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-flash",
    models: ["deepseek-flash", "deepseek-chat", "deepseek-reasoner"],
  },
  {
    id: "openai",
    name: "OpenAI",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4.1-mini"],
  },
  {
    id: "opencode",
    name: "OpenCode",
    protocol: "openai",
    baseUrl: "https://opencode.ai/inference/openai/v1",
    subscription: {
      label: "Go 订阅",
      baseUrl: "https://opencode.ai/inference/go/openai/v1",
      hint: "适用于 Go、Go Plus 和 Go Teams。",
    },
    defaultModel: "deepseek-v4.1-flash",
    models: ["deepseek-v4.1-flash", "deepseek-v4-pro"],
  },
  {
    id: "siliconflow",
    name: "硅基流动 (SiliconFlow)",
    protocol: "openai",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "",
    models: [],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-5-5",
    models: ["claude-sonnet-5-5", "claude-sonnet-4-6", "claude-haiku-4-5"],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    protocol: "openai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-3.5-flash-lite",
    models: ["gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-pro"],
  },
  {
    id: "qwen",
    name: "通义千问 (Qwen)",
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    models: ["qwen-plus", "qwen-turbo"],
  },
  {
    id: "glm",
    name: "智谱 GLM",
    protocol: "openai",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-flash",
    models: ["glm-4-flash", "glm-4.5-air"],
  },
  {
    id: "zai",
    name: "Z.ai (智谱国际)",
    protocol: "openai",
    baseUrl: "https://api.z.ai/api/paas/v4",
    defaultModel: "glm-4.5-air",
    models: ["glm-4.5-air", "glm-4.5"],
  },
  {
    id: "kimi",
    name: "Kimi (月之暗面)",
    protocol: "openai",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-8k",
    models: ["moonshot-v1-8k", "kimi-k2-0711-preview"],
  },
  {
    id: "minimax",
    name: "MiniMax",
    protocol: "openai",
    baseUrl: "https://api.minimax.cn/v1",
    defaultModel: "MiniMax-M1",
    models: ["MiniMax-M1", "MiniMax-M3.1-Flash"],
  },
  {
    id: "mimo",
    name: "小米 MiMo",
    protocol: "openai",
    baseUrl: "https://api.xiaomimimo.com/v1",
    defaultModel: "mimo-v2.6-pro",
    models: ["mimo-v2.6-pro", "mimo-v2.6-flash", "mimo-v2.5-pro"],
  },
  {
    id: "longcat",
    name: "美团 LongCat",
    protocol: "openai",
    baseUrl: "https://api.longcat.chat/openai/v1",
    defaultModel: "LongCat-2.5",
    models: ["LongCat-2.5"],
  },
  {
    id: "stepfun",
    name: "阶跃星辰 (StepFun)",
    protocol: "openai",
    baseUrl: "https://api.stepfun.com/v1",
    subscription: {
      label: "Step Plan 订阅",
      baseUrl: "https://api.stepfun.com/step_plan/v1",
      hint: "使用 Step API Key，消耗 Step Plan 套餐额度。",
    },
    defaultModel: "step-3.7-flash",
    models: ["step-3.7-flash", "step-5"],
  },
  {
    id: "doubao",
    name: "火山方舟 (豆包)",
    protocol: "openai",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-1-5-lite-32k-250115",
    models: ["doubao-1-5-lite-32k-250115", "doubao-seed-1-6-250615"],
  },
  {
    id: DOUBAO_SPEECH_ID,
    name: "豆包语音（火山引擎）",
    protocol: "openai",
    baseUrl: DOUBAO_SPEECH_ORIGIN,
    defaultModel: "",
    models: [],
  },
  {
    id: "qianfan",
    name: "百度千帆",
    protocol: "openai",
    baseUrl: "https://qianfan.baidubce.com/v2",
    defaultModel: "ernie-4.0-turbo-8k",
    models: ["ernie-4.0-turbo-8k", "ernie-3.5-8k"],
  },
  {
    id: "hunyuan",
    name: "腾讯云混元",
    protocol: "openai",
    baseUrl: "https://tokenhub.tencentmaas.com/v1",
    subscription: {
      label: "Token Plan 企业版",
      baseUrl: "https://tokenhub.tencentmaas.com/plan/v3",
      hint: "使用企业版套餐专属 API Key。轻享套餐仅支持 auto，专业套餐可手动添加模型。",
      models: ["auto"],
      separateKey: true,
    },
    defaultModel: "hy4-flash",
    models: ["hy4-flash", "hy4"],
  },
  {
    id: "grok",
    name: "xAI (Grok)",
    protocol: "openai",
    baseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-3-mini",
    models: ["grok-3-mini", "grok-3"],
  },
  {
    id: "mistral",
    name: "Mistral",
    protocol: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-small-latest",
    models: ["mistral-small-latest", "mistral-large-latest"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    models: ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4"],
  },
];

const iconsByHost = new Map(
  LLM_PROVIDERS.map(({ baseUrl, id }) => [new URL(baseUrl).hostname, id]),
);

export function providerIcon(baseUrl: string) {
  const url = URL.parse(baseUrl);
  if (url?.protocol !== "https:" && url?.protocol !== "http:") return;
  const symbol = iconsByHost.get(url.hostname);
  return symbol ? { symbol } : { favicon: `${url.origin}/favicon.ico` };
}
