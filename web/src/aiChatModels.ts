import { useMemo } from "react";
import { modelKind } from "../../shared/modelCatalog.mts";
import { getReasoningOptions } from "../../shared/llmEndpoint.mts";
import type {
  ChatModelBinding,
  LlmProviderConfig,
  ReasoningEffort,
} from "../../shared/contracts";

export type { ChatModelBinding };

export const effortLabels: Record<ReasoningEffort, string> = {
  none: "即时",
  minimal: "极低",
  low: "轻度",
  medium: "标准",
  high: "深度",
  xhigh: "超高",
  max: "最高",
};

export function modelLabel(providerName: string, name: string) {
  const provider = providerName.trim();
  if (!provider || !name.toLowerCase().startsWith(provider.toLowerCase()))
    return name;
  const rest = name.slice(provider.length);
  const label = rest.replace(/^[\s·:/_-]+/, "");
  return label !== rest && label ? label : name;
}

function textModels(
  provider: LlmProviderConfig,
  bindings: (Partial<ChatModelBinding> | null | undefined)[],
) {
  const models = new Map(
    provider.models
      .filter((model) => modelKind(model) === "text")
      .map(({ id, label }) => [id, label]),
  );
  // A saved binding can use a model ID entered by hand.
  for (const binding of bindings) {
    if (
      binding?.providerId === provider.id &&
      binding.model &&
      modelKind(
        provider.models.find((m) => m.id === binding.model) ?? {
          id: binding.model,
        },
      ) === "text" &&
      !models.has(binding.model)
    ) {
      models.set(binding.model, undefined);
    }
  }
  return models;
}

export function adviceModelBinding(
  providers: LlmProviderConfig[],
  { providerId, model }: ChatModelBinding,
) {
  if (!providerId) return;
  return {
    providerId,
    model:
      model ||
      providers.find(({ id }) => id === providerId)?.defaultModel ||
      "",
  };
}

export function featureModelOptions(
  available: LlmProviderConfig[],
  bindings: (ChatModelBinding | undefined)[],
) {
  return available.flatMap((provider) => {
    const models = textModels(provider, [
      { providerId: provider.id, model: provider.defaultModel },
      ...bindings,
    ]);
    return [...models].map(([model, name]) => ({
      providerId: provider.id,
      model,
      label: provider.name + " · " + modelLabel(provider.name, name || model),
      search: [provider.name, name, model].join(" ").toLowerCase(),
    }));
  });
}

export function getChatModels(
  available: LlmProviderConfig[],
  preferred: ChatModelBinding | null,
  explicit: Partial<ChatModelBinding> | null,
  preferredEffort?: ReasoningEffort,
) {
  const groups = available
    .map((provider) => {
      const models = textModels(provider, [preferred, explicit]);
      return {
        ...provider,
        models: [...models].map(([id, label]) => ({
          id,
          label: modelLabel(provider.name, label || id),
        })),
      };
    })
    .filter(({ models }) => models.length > 0);
  const options = groups.flatMap((provider) =>
    provider.models.map(({ id }) => ({ providerId: provider.id, model: id })),
  );
  const findModel = (binding: Partial<ChatModelBinding>) =>
    options.find(
      ({ providerId, model }) =>
        providerId === binding.providerId && model === binding.model,
    );
  let defaultModel: ChatModelBinding | undefined;
  if (preferred?.providerId || preferred?.model) {
    defaultModel = findModel(preferred);
  } else if (preferred && groups.length) {
    const first = groups[0];
    defaultModel = {
      providerId: first.id,
      model:
        first.models.find((m) => m.id === first.defaultModel)?.id ??
        first.models[0].id,
    };
  }
  const selected = explicit ? findModel(explicit) : defaultModel;
  const provider = groups.find(({ id }) => id === selected?.providerId);
  const selectedProvider = available.find(
    ({ id }) => id === selected?.providerId,
  );
  const spec = selectedProvider?.models.find(
    ({ id }) => id === selected?.model,
  );
  const reasoning =
    selected && provider
      ? getReasoningOptions(provider.protocol, selected.model)
      : undefined;
  const effortOverride = reasoning?.levels.find(
    (level) => level === preferredEffort,
  );
  const effort = effortOverride ?? reasoning?.defaultLevel;
  return {
    groups,
    options,
    defaultModel,
    selected,
    selectedProvider,
    spec,
    providerName: provider?.name,
    selectedLabel: provider?.models.find(({ id }) => id === selected?.model)
      ?.label,
    reasoning,
    effortOverride,
    effort,
    effortLabel: effort ? effortLabels[effort] : "模型默认",
  };
}

export type ActiveChatModel = Pick<
  ReturnType<typeof getChatModels>,
  "spec" | "providerName" | "selectedLabel"
>;

export function useChatModels(
  ...[available, preferred, explicit, effort]: Parameters<typeof getChatModels>
) {
  return useMemo(
    () => getChatModels(available, preferred, explicit, effort),
    [available, preferred, explicit, effort],
  );
}
