import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { QuitAdviceModelOption } from "../../shared/contracts";
import {
  customModelError,
  imageDimensions,
} from "../../shared/customModel.mts";
import { modelTokensText, parseModelTokens } from "./llmProviders";
import Modal from "./Modal";

const fields = [
  { key: "id", label: "模型 ID", placeholder: "供应商提供的完整模型 ID" },
  { key: "label", label: "显示名称", placeholder: "留空使用模型 ID" },
  {
    key: "contextWindow",
    label: "上下文窗口",
    placeholder: "如 128K",
    choices: ["128K", "200K", "256K", "400K", "512K", "1M"],
  },
  {
    key: "maxOutputTokens",
    label: "最大输出",
    placeholder: "如 32K",
    choices: ["8K", "16K", "32K", "64K", "128K"],
  },
  { key: "maxImages", label: "每次请求的图片数", placeholder: "如 8" },
  { key: "maxImageDimension", label: "图片尺寸" },
  {
    key: "compactionThreshold",
    label: "压缩阈值",
    placeholder: "如 500K",
    choices: ["128K", "200K", "272K", "500K", "1M"],
  },
] as const;

export default function CustomModelDialog({
  model,
  models,
  onSave,
  onRemove,
  onClose,
}: {
  model?: QuitAdviceModelOption;
  models: QuitAdviceModelOption[];
  onSave: (value: QuitAdviceModelOption) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const prefix = useId();
  const [values, setValues] = useState(() => ({
    id: model?.id ?? "",
    label: model?.label ?? "",
    contextWindow: modelTokensText(model?.contextWindow),
    maxOutputTokens: modelTokensText(model?.maxOutputTokens),
    maxImages: model?.maxImages?.toString() ?? "",
    compactionThreshold: modelTokensText(model?.compactionThreshold),
    maxImageDimension: model?.maxImageDimension?.toString() ?? "original",
  }));
  const [submitted, setSubmitted] = useState(false);
  const images = values.maxImages.trim();
  const option: QuitAdviceModelOption = {
    custom: true,
    id: values.id.trim(),
    label: values.label.trim() || undefined,
    contextWindow: parseModelTokens(values.contextWindow),
    maxOutputTokens: parseModelTokens(values.maxOutputTokens),
    compactionThreshold: parseModelTokens(values.compactionThreshold),
    maxImages: !images
      ? undefined
      : /^\d+$/.test(images)
        ? Number(images)
        : NaN,
    maxImageDimension: imageDimensions.find(
      (n) => String(n) === values.maxImageDimension,
    ),
  };
  const error =
    customModelError(option) ??
    (models.some((m) => m !== model && m.id === option.id)
      ? { field: "id", message: "该供应商已有相同的模型 ID" }
      : undefined);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (error) {
      setSubmitted(true);
      event.currentTarget
        .querySelector<HTMLElement>('[name="' + error.field + '"]')
        ?.focus();
      return;
    }
    onSave(option);
  }

  return (
    <Modal
      title={model ? "编辑自定义模型" : "添加自定义模型"}
      onClose={onClose}
    >
      <form className="editor-form" onSubmit={submit} noValidate>
        <FieldGroup className="gap-4">
          <p className="text-sm text-muted-foreground">
            仅模型 ID 必填，保存供应商后生效。Token 数支持 K 和 M 简写。
          </p>
          {fields.map((field) => {
            const { key, label } = field;
            const id = prefix + key;
            const invalid = submitted && error?.field === key;
            const value = values[key];
            function change(next: string) {
              setValues({ ...values, [key]: next });
            }
            return (
              <Field
                key={key}
                data-invalid={invalid}
                className="gap-2 @md/field-group:grid @md/field-group:grid-cols-[8.5rem_minmax(0,1fr)]"
              >
                <FieldLabel
                  id={id + "-label"}
                  htmlFor={key === "maxImageDimension" ? undefined : id}
                  className="@md/field-group:pt-2"
                >
                  {label}
                </FieldLabel>
                <FieldContent className="min-w-0 gap-2">
                  {key === "maxImageDimension" ? (
                    <ToggleGroup
                      size="sm"
                      variant="outline"
                      spacing={0}
                      className="w-full"
                      aria-labelledby={id + "-label"}
                      value={[value]}
                      onValueChange={([next]) => {
                        if (next) change(next);
                      }}
                    >
                      <ToggleGroupItem
                        className="flex-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                        value="original"
                      >
                        原尺寸
                      </ToggleGroupItem>
                      {imageDimensions.map((n) => (
                        <ToggleGroupItem
                          className="flex-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                          key={n}
                          value={String(n)}
                        >
                          {n} px
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  ) : (
                    <Input
                      data-autofocus={key === "id" ? "" : undefined}
                      id={id}
                      name={key}
                      value={value}
                      required={key === "id"}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? id + "-error" : undefined}
                      placeholder={field.placeholder}
                      inputMode={key === "maxImages" ? "numeric" : undefined}
                      onChange={(e) => change(e.target.value)}
                    />
                  )}
                  {"choices" in field && (
                    <ToggleGroup
                      aria-label={label + "快捷值"}
                      size="sm"
                      variant="outline"
                      className="max-w-full flex-wrap gap-1.5"
                      value={[value.toUpperCase()]}
                      onValueChange={([next]) => change(next ?? "")}
                    >
                      {field.choices.map((n) => (
                        <ToggleGroupItem
                          className="h-6 rounded-full px-2 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                          key={n}
                          value={n}
                        >
                          {n}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  )}
                  {key === "compactionThreshold" && (
                    <p className="text-xs text-muted-foreground">
                      超过阈值时压缩历史消息。已知窗口时会为回复预留空间。
                    </p>
                  )}
                  {invalid && (
                    <FieldError id={id + "-error"}>{error.message}</FieldError>
                  )}
                </FieldContent>
              </Field>
            );
          })}
        </FieldGroup>
        <div className="modal-footer items-center">
          {model && (
            <Button
              className="mr-auto"
              variant="destructive"
              type="button"
              onClick={onRemove}
            >
              移除模型
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit">{model ? "保存修改" : "添加模型"}</Button>
        </div>
      </form>
    </Modal>
  );
}
