import { ANTHROPIC_MODELS } from "@earendil-works/pi-ai/providers/anthropic.models";
import { DEEPSEEK_MODELS } from "@earendil-works/pi-ai/providers/deepseek.models";
import { GOOGLE_MODELS } from "@earendil-works/pi-ai/providers/google.models";
import { OPENAI_MODELS } from "@earendil-works/pi-ai/providers/openai.models";
import type { QuitAdviceModelOption } from "../../shared/contracts";

// Only infer limits for the matching official endpoint. A proxy can impose its own cap.
const catalogs = new Map<string, Record<string, { contextWindow: number }>>([
  ["https://api.deepseek.com", DEEPSEEK_MODELS],
  ["https://api.openai.com", OPENAI_MODELS],
  ["https://api.anthropic.com", ANTHROPIC_MODELS],
  ["https://generativelanguage.googleapis.com", GOOGLE_MODELS],
]);

export function withCatalogWindows(
  baseUrl: string,
  models: QuitAdviceModelOption[],
) {
  const catalog = catalogs.get(URL.parse(baseUrl)?.origin ?? "");
  if (!catalog) return models;
  return models.map((model) => {
    if (model.contextWindow || model.inputTokenLimit) return model;
    const catalogContextWindow = catalog[model.id]?.contextWindow;
    return catalogContextWindow ? { ...model, catalogContextWindow } : model;
  });
}
