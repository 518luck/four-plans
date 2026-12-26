import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ChatModelBinding, featureModelOptions } from "./aiChatModels";

type ModelOption = ReturnType<typeof featureModelOptions>[number];

export default function FeatureModelPicker({
  name,
  inherit,
  options,
  binding,
  disabled,
  saving,
  onChange,
}: {
  name: string;
  inherit: string;
  options: ModelOption[];
  binding?: ChatModelBinding;
  disabled: boolean;
  saving: boolean;
  onChange: (value: ChatModelBinding) => void;
}) {
  const follow = { providerId: "", model: "", label: inherit, search: inherit };
  const selected = binding
    ? options.find(
        (item) =>
          item.providerId === binding.providerId &&
          item.model === binding.model,
      )
    : follow;
  const label = selected?.label ?? "原模型不可用";
  return (
    <Combobox.Root
      items={[follow, ...options]}
      value={selected ?? null}
      disabled={disabled}
      autoHighlight
      itemToStringLabel={(item) => item.label}
      filter={(item, query) => item.search.includes(query.trim().toLowerCase())}
      onValueChange={(item, details) => {
        if (details.reason === "item-press" && item && item !== selected)
          onChange({ providerId: item.providerId, model: item.model });
      }}
    >
      <Combobox.Trigger
        aria-label={name + "模型，" + label}
        title={binding ? label + " · " + binding.model : label}
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-w-0 max-w-full justify-self-end px-1.5 text-xs font-normal text-muted-foreground"
          />
        }
      >
        <span className="truncate">{saving ? "保存中…" : label}</span>
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner
          align="end"
          sideOffset={4}
          className="isolate z-50"
        >
          <Combobox.Popup className="popup-motion flex max-h-[min(22rem,var(--available-height))] w-80 max-w-(--available-width) flex-col overflow-hidden rounded-(--radius-menu) bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10">
            <div className="relative m-2">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Combobox.Input
                render={<Input className="pl-8" />}
                aria-label={"搜索" + name + "模型"}
                placeholder="搜索供应商、模型名称或 ID"
              />
            </div>
            <Combobox.Empty className="text-center text-sm text-muted-foreground not-empty:px-3 not-empty:py-4">
              没有匹配的文本模型
            </Combobox.Empty>
            <Combobox.List className="min-h-0 overflow-y-auto overscroll-contain p-(--spacing-menu-inset) pt-0">
              {(item: ModelOption) => (
                <Combobox.Item
                  key={JSON.stringify([item.providerId, item.model])}
                  value={item}
                  className="flex cursor-default items-center gap-2 rounded-(--radius-menu-item) px-2 py-2 text-sm data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {item.label}
                    {item.model && (
                      <span className="block text-xs text-muted-foreground">
                        {item.model}
                      </span>
                    )}
                  </span>
                  <Combobox.ItemIndicator>
                    <Check className="size-4" aria-hidden="true" />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
