import { useId } from "react";
import { Field, FieldLabel } from "@/components/ui/field";
import type {
  ChatModelBinding,
  LlmProviderConfig,
} from "../../shared/contracts";
import { useChatModels } from "./aiChatModels";
import SelectField from "./SelectField";

export default function ModelSelectField({
  label,
  providers,
  value,
  onChange,
  inheritLabel,
  disabled,
}: {
  label: string;
  providers: LlmProviderConfig[];
  value?: ChatModelBinding;
  onChange: (binding: ChatModelBinding | undefined) => void;
  inheritLabel: string;
  disabled?: boolean;
}) {
  const id = useId();
  const { groups, selected } = useChatModels(providers, null, value ?? null);
  const items = groups.flatMap((provider) =>
    provider.models.map((model) => ({
      value: provider.id + ":" + model.id,
      label: provider.name + " · " + model.label,
      binding: { providerId: provider.id, model: model.id },
    })),
  );
  const current = value ? value.providerId + ":" + value.model : "";
  return (
    <Field className="min-w-0 gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <SelectField
        id={id}
        disabled={disabled || (!value && !groups.length)}
        value={current}
        items={[
          { value: "", label: inheritLabel },
          ...items,
          ...(value && !selected
            ? [
                {
                  value: current,
                  label: value.model + "（不可用）",
                  disabled: true,
                },
              ]
            : []),
        ]}
        onValueChange={(next) =>
          onChange(items.find((item) => item.value === next)?.binding)
        }
      />
    </Field>
  );
}
