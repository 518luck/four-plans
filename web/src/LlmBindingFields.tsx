import { useId, useState } from "react";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { Check, ChevronDown } from "lucide-react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  ChatModelBinding,
  LlmProviderConfig,
} from "../../shared/contracts";
import { modelKind } from "../../shared/modelCatalog.mts";
import { matchesModel, defaultTextModel } from "./llmProviders";
import { ProviderIcon } from "./LlmProvidersPanel";

function providerLabel({ baseUrl, name }: LlmProviderConfig) {
  return (
    <span className="flex min-w-0 items-center gap-2" title={name}>
      <ProviderIcon key={baseUrl} baseUrl={baseUrl} />
      <span className="truncate">{name}</span>
    </span>
  );
}

export default function LlmBindingFields({
  providers,
  binding,
  onChange,
}: {
  providers: LlmProviderConfig[];
  binding: ChatModelBinding;
  onChange: (binding: ChatModelBinding) => void;
}) {
  const providerId = useId();
  const modelId = useId();
  const [filtering, setFiltering] = useState(false);
  const provider = providers.find(({ id }) => id === binding.providerId);
  const textModels =
    provider?.models.filter((m) => modelKind(m) === "text") ?? [];
  const items = [
    { value: "", label: "未选择供应商", disabled: false },
    ...(binding.providerId && !provider
      ? [
          {
            value: binding.providerId,
            label: "已失效 · " + binding.providerId,
            disabled: true,
          },
        ]
      : []),
    ...providers.map((item) => ({
      value: item.id,
      label: providerLabel(item),
      disabled: false,
    })),
  ];

  return (
    <>
      <Field className="min-w-0 gap-1.5">
        <FieldLabel htmlFor={providerId}>供应商</FieldLabel>
        <Select
          value={binding.providerId}
          items={items}
          onValueChange={(value) => {
            if (value === null) return;
            const next = providers.find(({ id }) => id === value);
            onChange({ providerId: value, model: defaultTextModel(next) });
          }}
        >
          <SelectTrigger id={providerId} className="w-full min-w-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {items.map(({ value, label, disabled }) => (
                <SelectItem key={value} value={value} disabled={disabled}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <Field className="min-w-0 gap-1.5">
        <FieldLabel htmlFor={modelId}>模型</FieldLabel>
        <Autocomplete.Root
          items={textModels}
          openOnInputClick
          disabled={!provider}
          value={binding.model}
          onOpenChange={(open) => {
            if (!open) setFiltering(false);
          }}
          onValueChange={(model, details) => {
            setFiltering(details.reason === "input-change");
            onChange({ ...binding, model });
          }}
          itemToStringValue={(model) => model.id}
          filter={(model, query) =>
            !filtering || matchesModel(model, query.toLowerCase())
          }
        >
          <Autocomplete.InputGroup className="relative min-w-0">
            <Autocomplete.Input
              id={modelId}
              render={<Input className="truncate pr-10!" />}
              title={binding.model}
              placeholder={provider ? "选择或输入模型 ID" : "请先选择供应商"}
            />
            <Autocomplete.Trigger
              type="button"
              aria-label="展开模型列表"
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <ChevronDown className="size-4" aria-hidden="true" />
            </Autocomplete.Trigger>
          </Autocomplete.InputGroup>
          <Autocomplete.Portal>
            <Autocomplete.Positioner
              align="start"
              sideOffset={4}
              className="isolate z-50"
            >
              <Autocomplete.Popup className="popup-motion w-(--anchor-width) max-w-(--available-width) rounded-(--radius-menu) bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10">
                <Autocomplete.Empty className="text-xs text-muted-foreground not-empty:px-3 not-empty:pt-2">
                  未找到匹配项，可直接输入模型 ID。
                </Autocomplete.Empty>
                <Autocomplete.List className="max-h-[min(20rem,var(--available-height))] overflow-y-auto p-(--spacing-menu-inset)">
                  {(model) => (
                    <Autocomplete.Item
                      key={model.id}
                      value={model}
                      aria-current={model.id === binding.model || undefined}
                      className="flex cursor-default items-center gap-2 rounded-(--radius-menu-item) px-2 py-1.5 text-sm data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                    >
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        {model.id}
                        {model.label && model.label !== model.id && (
                          <span className="ml-2 text-muted-foreground">
                            {model.label}
                          </span>
                        )}
                      </span>
                      {model.id === binding.model && (
                        <Check className="size-4 shrink-0" aria-hidden="true" />
                      )}
                    </Autocomplete.Item>
                  )}
                </Autocomplete.List>
              </Autocomplete.Popup>
            </Autocomplete.Positioner>
          </Autocomplete.Portal>
        </Autocomplete.Root>
      </Field>
    </>
  );
}
