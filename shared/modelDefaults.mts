import type { ChatModelBinding, MascotChatSettings } from "./contracts";

export const defaultModelFeatures = [
  "chat",
  "mascot",
  "board",
  "smallTalk",
  "scheduled",
  "diary",
] as const;
export const modelFeatures = [
  ...defaultModelFeatures,
  "side",
  "compaction",
] as const;
export type ModelFeature = (typeof modelFeatures)[number];

export function featureModel(
  settings: MascotChatSettings,
  feature: (typeof defaultModelFeatures)[number],
): ChatModelBinding {
  return (
    settings.featureModels?.[feature] ?? {
      providerId: settings.providerId,
      model: settings.model,
    }
  );
}
