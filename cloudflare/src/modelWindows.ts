import { ANTHROPIC_MODELS } from "@earendil-works/pi-ai/providers/anthropic.models";
import { DEEPSEEK_MODELS } from "@earendil-works/pi-ai/providers/deepseek.models";
import { GOOGLE_MODELS } from "@earendil-works/pi-ai/providers/google.models";
import { MINIMAX_CN_MODELS } from "@earendil-works/pi-ai/providers/minimax-cn.models";
import { MISTRAL_MODELS } from "@earendil-works/pi-ai/providers/mistral.models";
import { MOONSHOTAI_CN_MODELS } from "@earendil-works/pi-ai/providers/moonshotai-cn.models";
import { OPENAI_MODELS } from "@earendil-works/pi-ai/providers/openai.models";
import { OPENROUTER_MODELS } from "@earendil-works/pi-ai/providers/openrouter.models";
import { XAI_MODELS } from "@earendil-works/pi-ai/providers/xai.models";
import { XIAOMI_MODELS } from "@earendil-works/pi-ai/providers/xiaomi.models";
import { ZAI_MODELS } from "@earendil-works/pi-ai/providers/zai.models";
import type { QuitAdviceModelOption } from "../../shared/contracts";

// Use the same origin-scoped references for chat requests and the public model list.
// A custom proxy may expose a model with the same ID and a different window.
const glm = {
  ...ZAI_MODELS,
  "glm-4.5": { contextWindow: 128_000 },
  "glm-4.5-air": { contextWindow: 128_000 },
};
const catalogs = new Map<
  string,
  Record<
    string,
    { contextWindow: number; maxTokens?: number; input?: readonly string[] }
  >
>([
  [
    "https://api.deepseek.com",
    {
      ...DEEPSEEK_MODELS,
      "deepseek-v4-flash": DEEPSEEK_MODELS["deepseek-flash"],
      "deepseek-chat": DEEPSEEK_MODELS["deepseek-flash"],
      "deepseek-reasoner": DEEPSEEK_MODELS["deepseek-flash"],
    },
  ],
  ["https://api.openai.com", OPENAI_MODELS],
  ["https://api.anthropic.com", ANTHROPIC_MODELS],
  ["https://generativelanguage.googleapis.com", GOOGLE_MODELS],
  [
    "https://dashscope.aliyuncs.com",
    {
      "qwen-plus": { contextWindow: 1_000_000 },
      "qwen-turbo": { contextWindow: 1_000_000 },
    },
  ],
  [
    "https://open.bigmodel.cn",
    { ...glm, "glm-4-flash": { contextWindow: 128_000 } },
  ],
  ["https://api.z.ai", glm],
  [
    "https://api.moonshot.cn",
    {
      ...MOONSHOTAI_CN_MODELS,
      "moonshot-v1-8k": { contextWindow: 8_192 },
      "kimi-k2-0711-preview": { contextWindow: 131_072 },
    },
  ],
  [
    "https://api.minimax.cn",
    {
      ...MINIMAX_CN_MODELS,
      "MiniMax-M1": { contextWindow: 1_000_000 },
    },
  ],
  [
    "https://api.xiaomimimo.com",
    {
      ...XIAOMI_MODELS,
      "mimo-v2.5-pro": { contextWindow: 1_048_576 },
    },
  ],
  ["https://api.longcat.chat", { "LongCat-2.5": { contextWindow: 1_048_576 } }],
  [
    "https://api.stepfun.com",
    {
      "step-2-mini": { contextWindow: 8_000 },
      "step-1-8k": { contextWindow: 8_000 },
    },
  ],
  [
    "https://ark.cn-beijing.volces.com",
    {
      "doubao-1-5-lite-32k-250115": { contextWindow: 32_000 },
      "doubao-seed-1-6-250615": { contextWindow: 256_000 },
    },
  ],
  [
    "https://qianfan.baidubce.com",
    {
      "ernie-4.0-turbo-8k": { contextWindow: 8_192 },
      "ernie-3.5-8k": { contextWindow: 8_192 },
    },
  ],
  [
    "https://api.hunyuan.cloud.tencent.com",
    {
      "hunyuan-turbos-latest": { contextWindow: 44_000 },
      "hunyuan-lite": { contextWindow: 256_000 },
    },
  ],
  [
    "https://api.x.ai",
    {
      ...XAI_MODELS,
      "grok-3": { contextWindow: 131_072 },
      "grok-3-mini": { contextWindow: 131_072 },
    },
  ],
  ["https://api.mistral.ai", MISTRAL_MODELS],
  [
    "https://openrouter.ai",
    {
      ...OPENROUTER_MODELS,
      "anthropic/claude-sonnet-4": { contextWindow: 200_000 },
    },
  ],
]);

// Use Pi's declaration only for a matching provider. Custom endpoints negotiate on send.
export function catalogModel(baseUrl: string, modelId: string) {
  return catalogs.get(URL.parse(baseUrl)?.origin ?? "")?.[modelId];
}

export function withCatalogWindows(
  baseUrl: string,
  models: QuitAdviceModelOption[],
) {
  const catalog = catalogs.get(URL.parse(baseUrl)?.origin ?? "");
  if (!catalog) return models;
  return models.map((model) => {
    if (model.contextWindow || model.kind) return model;
    const catalogContextWindow = catalog[model.id]?.contextWindow;
    return catalogContextWindow ? { ...model, catalogContextWindow } : model;
  });
}

export function chatModelSpec(baseUrl: string, model: QuitAdviceModelOption) {
  const catalog = catalogModel(baseUrl, model.id);
  const [spec] = withCatalogWindows(baseUrl, [model]);
  return {
    spec,
    contextWindow: spec.contextWindow ?? spec.catalogContextWindow,
    maxTokens: spec.maxOutputTokens ?? catalog?.maxTokens,
    imageInput: catalog?.input?.includes("image") !== false,
  };
}
