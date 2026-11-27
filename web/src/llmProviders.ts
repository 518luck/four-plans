import type { QuitAdviceProtocol } from "../../shared/contracts";

export interface LlmProvider {
  id: string;
  name: string;
  hint: string;
  protocol: QuitAdviceProtocol;
  baseUrl: string;
  defaultModel: string;
  models: readonly string[];
  legacyModels?: readonly string[];
}

export const LLM_PROVIDERS: readonly LlmProvider[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    hint: "深度求索",
    protocol: "openai",
    baseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-flash",
    models: ["deepseek-flash", "deepseek-chat", "deepseek-reasoner"],
    legacyModels: ["deepseek-chat", "deepseek-reasoner"],
  },
  {
    id: "openai",
    name: "OpenAI",
    hint: "官方接口",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4.1-mini"],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    hint: "原生协议",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-5-5",
    models: [
      "claude-sonnet-5-5",
      "claude-sonnet-4-5",
      "claude-3-5-haiku-latest",
    ],
    legacyModels: ["claude-sonnet-4-5", "claude-3-5-haiku-latest"],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    hint: "官方兼容",
    protocol: "openai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-3.5-flash-lite",
    models: ["gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-pro"],
    legacyModels: ["gemini-2.5-flash", "gemini-2.5-pro"],
  },
  {
    id: "qwen",
    name: "通义千问 (Qwen)",
    hint: "阿里云百炼",
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    models: ["qwen-plus", "qwen-turbo"],
  },
  {
    id: "glm",
    name: "智谱 GLM",
    hint: "中国区接口",
    protocol: "openai",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-flash",
    models: ["glm-4-flash", "glm-4.5-air"],
  },
  {
    id: "zai",
    name: "Z.ai (智谱国际)",
    hint: "国际站接口",
    protocol: "openai",
    baseUrl: "https://api.z.ai/api/paas/v4",
    defaultModel: "glm-4.5-air",
    models: ["glm-4.5-air", "glm-4.5"],
  },
  {
    id: "kimi",
    name: "Kimi (月之暗面)",
    hint: "中国区接口",
    protocol: "openai",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-8k",
    models: ["moonshot-v1-8k", "kimi-k2-0711-preview"],
  },
  {
    id: "minimax",
    name: "MiniMax",
    hint: "中国区接口",
    protocol: "openai",
    baseUrl: "https://api.minimaxi.com/v1",
    defaultModel: "MiniMax-M1",
    models: ["MiniMax-M1", "MiniMax-M3.1-Flash"],
  },
  {
    id: "mimo",
    name: "小米 MiMo",
    hint: "官方兼容",
    protocol: "openai",
    baseUrl: "https://api.xiaomimimo.com/v1",
    defaultModel: "mimo-v2.6-pro",
    models: ["mimo-v2.6-pro", "mimo-v2.6-flash", "mimo-v2.5-pro"],
    legacyModels: ["mimo-v2.5-pro"],
  },
  {
    id: "longcat",
    name: "美团 LongCat",
    hint: "官方兼容",
    protocol: "openai",
    baseUrl: "https://api.longcat.chat/openai/v1",
    defaultModel: "LongCat-2.5",
    models: ["LongCat-2.5"],
  },
  {
    id: "stepfun",
    name: "阶跃星辰 (StepFun)",
    hint: "国内直连",
    protocol: "openai",
    baseUrl: "https://api.stepfun.com/v1",
    defaultModel: "step-2-mini",
    models: ["step-2-mini", "step-1-8k"],
  },
  {
    id: "doubao",
    name: "火山方舟 (豆包)",
    hint: "火山引擎",
    protocol: "openai",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-1-5-lite-32k-250115",
    models: ["doubao-1-5-lite-32k-250115", "doubao-seed-1-6-250615"],
  },
  {
    id: "qianfan",
    name: "百度千帆",
    hint: "百度智能云",
    protocol: "openai",
    baseUrl: "https://qianfan.baidubce.com/v2",
    defaultModel: "ernie-4.0-turbo-8k",
    models: ["ernie-4.0-turbo-8k", "ernie-3.5-8k"],
  },
  {
    id: "hunyuan",
    name: "腾讯云混元",
    hint: "国内直连",
    protocol: "openai",
    baseUrl: "https://api.hunyuan.cloud.tencent.com/v1",
    defaultModel: "hunyuan-turbos-latest",
    models: ["hunyuan-turbos-latest", "hunyuan-lite"],
  },
  {
    id: "grok",
    name: "xAI (Grok)",
    hint: "官方接口",
    protocol: "openai",
    baseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-3-mini",
    models: ["grok-3-mini", "grok-3"],
  },
  {
    id: "mistral",
    name: "Mistral",
    hint: "官方接口",
    protocol: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-small-latest",
    models: ["mistral-small-latest", "mistral-large-latest"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    hint: "多模型聚合",
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    models: ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4"],
  },
];

function comparableBaseUrl(rawUrl: string, protocol: QuitAdviceProtocol) {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const suffix =
    protocol === "anthropic" ? /\/messages$/ : /\/chat\/completions$/;
  const path = url.pathname
    .replace(/\/+$/, "")
    .replace(suffix, "")
    .replace(/\/v1$/, "");
  return url.origin + path;
}

export function findLlmProvider(baseUrl: string, protocol: QuitAdviceProtocol) {
  const url = comparableBaseUrl(baseUrl, protocol);
  return LLM_PROVIDERS.find(
    (provider) =>
      provider.protocol === protocol &&
      comparableBaseUrl(provider.baseUrl, protocol) === url,
  );
}
