import { modelKind } from "../../shared/modelCatalog.mts";
import { getReasoningOptions } from "../../shared/llmEndpoint.mts";
import type {
  LlmProviderConfig,
  MascotChatSettings,
  ReasoningEffort,
} from "../../shared/contracts";

export type ChatModelBinding = Pick<MascotChatSettings, "providerId" | "model">;

function modelLabel(providerName: string, name: string) {
  const provider = providerName.trim();
  if (!provider || !name.toLowerCase().startsWith(provider.toLowerCase()))
    return name;
  const rest = name.slice(provider.length);
  const label = rest.replace(/^[\s·:/_-]+/, "");
  return label !== rest && label ? label : name;
}

export function getChatModels(
  available: LlmProviderConfig[],
  preferred: MascotChatSettings | null,
  explicit: Partial<ChatModelBinding> | null,
  preferredEffort?: ReasoningEffort,
) {
  const groups = available
    .map((provider) => {
      const models = new Map(
        provider.models
          .filter((model) => modelKind(model) === "text")
          .map(({ id, label }) => [id, label]),
      );
      // A saved binding can use a model ID entered by hand.
      for (const binding of [preferred, explicit]) {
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
  const binding = explicit ?? preferred;
  let selected: ChatModelBinding | undefined;
  if (binding?.providerId || binding?.model) {
    selected = options.find(
      ({ providerId, model }) =>
        providerId === binding.providerId && model === binding.model,
    );
  } else if (!explicit && preferred && groups.length) {
    const first = groups[0];
    selected = {
      providerId: first.id,
      model:
        first.models.find((m) => m.id === first.defaultModel)?.id ??
        first.models[0].id,
    };
  }
  const provider = groups.find(({ id }) => id === selected?.providerId);
  const reasoning =
    selected && provider
      ? getReasoningOptions(provider.protocol, selected.model)
      : undefined;
  const effortOverride = reasoning?.levels.find(
    (level) => level === preferredEffort,
  );
  return { groups, options, selected, reasoning, effortOverride };
}
