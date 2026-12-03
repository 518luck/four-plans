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
      <label>
        已配供应商
        <select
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
          <option value="" disabled={!allowUnbound}>
            {allowUnbound ? "未绑定模型供应商" : "选择模型供应商"}
          </option>
          {providers.map(({ id, name, protocol }) => (
            <option key={id} value={id}>
              {name} · {LLM_PROTOCOL_LABELS[protocol]}
            </option>
          ))}
        </select>
      </label>
      {binding.providerId && !provider && (
        <p className="llm-hint" role="status">
          当前绑定的供应商不可用，请重新选择。
        </p>
      )}
      {provider && (
        <label>
          选用模型
          <input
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
                <option key={id} value={id} label={label} />
              ))}
          </datalist>
        </label>
      )}
    </>
  );
}
