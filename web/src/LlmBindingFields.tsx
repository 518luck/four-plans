import { Label } from "@/components/ui/label";
import SelectField from "./SelectField";
import { Input } from "@/components/ui/input";
import { modelKind } from "../../shared/modelCatalog.mts";
import { Autocomplete } from "@base-ui/react/autocomplete";
import type { LlmProviderConfig } from "../../shared/contracts";
import { LLM_PROTOCOL_LABELS, matchesModel } from "./llmProviders";

type ModelBinding = { providerId: string; model: string };

export default function LlmBindingFields({
  providers,
  binding,
  onChange,
  allowUnbound = false,
}: {
  providers: LlmProviderConfig[];
  binding: ModelBinding;
  onChange: (binding: ModelBinding) => void;
  allowUnbound?: boolean;
}) {
  const provider = providers.find(({ id }) => id === binding.providerId);
  const textModels =
    provider?.models.filter((m) => modelKind(m) === "text") ?? [];
  const hasSelection = textModels.some(({ id }) => id === binding.model);
  return (
    <>
      <Label>
        已配供应商
        <SelectField
          value={provider?.id ?? ""}
          items={[
            {
              value: "",
              label: allowUnbound ? "未绑定模型供应商" : "选择模型供应商",
              disabled: !allowUnbound,
            },
            ...providers.map(({ id, name, protocol }) => ({
              value: id,
              label: `${name} · ${LLM_PROTOCOL_LABELS[protocol]}`,
            })),
          ]}
          onValueChange={(value) => {
            const next = providers.find(({ id }) => id === value);
            onChange({
              providerId: next?.id ?? "",
              model: next?.defaultModel ?? "",
            });
          }}
          required={!allowUnbound}
        />
      </Label>
      {binding.providerId && !provider && (
        <p className="llm-hint" role="status">
          当前绑定的供应商不可用，请重新选择。
        </p>
      )}
      {provider && (
        <Label>
          选用模型
          <Autocomplete.Root
            items={textModels}
            openOnInputClick
            value={binding.model}
            onValueChange={(model) => onChange({ ...binding, model })}
            itemToStringValue={(model) => model.id}
            filter={(model, query) =>
              hasSelection || matchesModel(model, query.toLowerCase())
            }
          >
            <Autocomplete.Input
              render={<Input />}
              placeholder={provider.defaultModel || "输入模型 ID"}
            />
            <Autocomplete.Portal>
              <Autocomplete.Positioner
                align="start"
                sideOffset={4}
                className="isolate z-50"
              >
                <Autocomplete.Popup className="popup-motion w-(--anchor-width) rounded-(--radius-menu) bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 data-empty:hidden">
                  <Autocomplete.List className="max-h-[min(20rem,var(--available-height))] overflow-y-auto p-(--spacing-menu-inset)">
                    {(model) => (
                      <Autocomplete.Item
                        key={model.id}
                        value={model}
                        className="cursor-default rounded-(--radius-menu-item) px-2 py-1.5 text-sm wrap-anywhere data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                      >
                        {model.id}
                        {model.label && model.label !== model.id && (
                          <span className="ml-2 text-muted-foreground">
                            {model.label}
                          </span>
                        )}
                      </Autocomplete.Item>
                    )}
                  </Autocomplete.List>
                </Autocomplete.Popup>
              </Autocomplete.Positioner>
            </Autocomplete.Portal>
          </Autocomplete.Root>
        </Label>
      )}
    </>
  );
}
