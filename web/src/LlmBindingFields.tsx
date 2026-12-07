import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { modelKind } from "../../shared/modelCatalog.mts";
import { useId } from "react";
import type { LlmProviderConfig } from "../../shared/contracts";
import { LLM_PROTOCOL_LABELS } from "./llmProviders";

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
  const modelList = useId();
  const provider = providers.find(({ id }) => id === binding.providerId);
  return (
    <>
      <Label>
        已配供应商
        <NativeSelect
          value={provider?.id ?? ""}
          onChange={(event) => {
            const next = providers.find(({ id }) => id === event.target.value);
            onChange({
              providerId: next?.id ?? "",
              model: next?.defaultModel ?? "",
            });
          }}
          required={!allowUnbound}
        >
          <NativeSelectOption value="" disabled={!allowUnbound}>
            {allowUnbound ? "未绑定模型供应商" : "选择模型供应商"}
          </NativeSelectOption>
          {providers.map(({ id, name, protocol }) => (
            <NativeSelectOption key={id} value={id}>
              {name} · {LLM_PROTOCOL_LABELS[protocol]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Label>
      {binding.providerId && !provider && (
        <p className="llm-hint" role="status">
          当前绑定的供应商不可用，请重新选择。
        </p>
      )}
      {provider && (
        <Label>
          选用模型
          <Input
            list={modelList}
            value={binding.model}
            placeholder={provider.defaultModel || "输入模型 ID"}
            onChange={(event) =>
              onChange({ ...binding, model: event.target.value })
            }
          />
          <datalist id={modelList}>
            {provider.models
              .filter((m) => modelKind(m) === "text")
              .map(({ id, label }) => (
                <NativeSelectOption key={id} value={id} label={label} />
              ))}
          </datalist>
        </Label>
      )}
    </>
  );
}
