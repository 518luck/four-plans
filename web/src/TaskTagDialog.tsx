import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { HexColorPicker } from "react-colorful";
import { TASK_TAG_NAME_LIMIT, type TaskTag } from "../../shared/contracts";
import { TaskTagBadge } from "./TaskTagBadge";

const presetColors = [
  { name: "紫色", value: "#8b5cf6" },
  { name: "粉色", value: "#ec4899" },
  { name: "青色", value: "#06b6d4" },
  { name: "蓝色", value: "#3b82f6" },
  { name: "绿色", value: "#10b981" },
  { name: "橙色", value: "#f59e0b" },
];

export type TaskTagDraft = Pick<TaskTag, "name" | "color" | "description"> & {
  id?: string;
};
export type TaskTagDialogDraft = Pick<TaskTagDraft, "id" | "name"> &
  Partial<Pick<TaskTagDraft, "color" | "description">>;

export default function TaskTagDialog({
  draft,
  saving,
  allowRename = false,
  finalFocus,
  onClose,
  onSave,
}: {
  draft: TaskTagDialogDraft;
  saving: boolean;
  allowRename?: boolean;
  finalFocus: RefObject<HTMLInputElement | null>;
  onClose: () => void;
  onSave: (draft: TaskTagDraft) => Promise<void>;
}) {
  const [name, setName] = useState(draft.name);
  const [color, setColor] = useState(draft.color ?? presetColors[0].value);
  const [description, setDescription] = useState(draft.description ?? "");
  const [error, setError] = useState("");
  const nameId = useId();
  const descriptionId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const editName = !draft.id || allowRename;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!name.trim() || [...name.trim()].length > TASK_TAG_NAME_LIMIT) {
      setError(`标签名称需要 1–${TASK_TAG_NAME_LIMIT} 个字。`);
      return;
    }
    setError("");
    try {
      await onSave({ id: draft.id, name: name.trim(), color, description });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "标签未保存，请重试。");
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (saving) details.cancel();
        else onClose();
      }}
    >
      <DialogContent
        className="task-tag-dialog"
        overlayClassName="task-tag-dialog-overlay"
        showCloseButton={false}
        initialFocus={editName ? nameRef : undefined}
        finalFocus={finalFocus}
      >
        <form onSubmit={submit}>
          <DialogHeader className="task-tag-dialog-header">
            <DialogTitle>
              {draft.id
                ? allowRename
                  ? "编辑标签"
                  : "修改标签颜色"
                : "新建标签"}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {editName
                ? "设置标签的名称、描述和颜色。"
                : `为「${draft.name}」选择新颜色。`}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="task-tag-dialog-body">
            {editName && (
              <>
                <Field className="gap-2">
                  <FieldLabel htmlFor={nameId}>标签名称</FieldLabel>
                  <Input
                    ref={nameRef}
                    id={nameId}
                    value={name}
                    placeholder="输入标签名称"
                    disabled={saving}
                    onChange={(event) => {
                      setName(event.target.value);
                      setError("");
                    }}
                  />
                </Field>
                <Field className="gap-2">
                  <FieldLabel htmlFor={descriptionId}>
                    标签描述（选填）
                  </FieldLabel>
                  <Textarea
                    id={descriptionId}
                    className="max-h-40"
                    value={description}
                    disabled={saving}
                    onChange={(event) => {
                      setDescription(event.target.value);
                      setError("");
                    }}
                  />
                </Field>
              </>
            )}
            <FieldSet className="gap-3">
              <FieldLegend>标签颜色</FieldLegend>
              <div className="task-tag-palette">
                <RadioGroup
                  aria-label="预设颜色"
                  className="task-tag-colors"
                  value={color}
                  disabled={saving}
                  onValueChange={setColor}
                >
                  {presetColors.map(({ name, value }) => (
                    <RadioGroupItem
                      key={value}
                      value={value}
                      aria-label={name}
                      title={name}
                      style={{ backgroundColor: value }}
                    />
                  ))}
                </RadioGroup>
                <div className="task-tag-preview">
                  <span>预览</span>
                  <TaskTagBadge tag={{ name: name.trim() || "标签", color }} />
                </div>
              </div>
              <HexColorPicker
                className="task-tag-color-picker"
                aria-label="自定义颜色"
                color={color}
                onChange={(next) => {
                  if (!saving) setColor(next);
                }}
              />
            </FieldSet>
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
          <DialogFooter className="task-tag-dialog-footer">
            {allowRename && (
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={onClose}
              >
                取消
              </Button>
            )}
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving
                ? "正在保存…"
                : draft.id
                  ? allowRename
                    ? "保存修改"
                    : "保存颜色"
                  : "创建标签"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
