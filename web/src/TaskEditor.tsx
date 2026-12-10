import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import ReminderAdvanceSelect from "./ReminderAdvanceSelect";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Bell, LoaderCircle, X } from "lucide-react";
import { lazy, Suspense, useId, useRef, useState } from "react";
import {
  BUCKET_ORDER,
  DEFAULT_TASK_IMPORTANCE,
  PLAN_BUCKETS,
  TASK_TITLE_LIMIT,
  TASK_NOTES_LIMIT,
  type TaskTag,
} from "../../shared/contracts";
import type { Bucket, Task } from "./api";
import ConfirmDialog from "./ConfirmDialog";
import DatePicker from "./DatePicker";
import type { TaskTagDraft } from "./TaskTagDialog";
import TaskTagPicker from "./TaskTagPicker";
import TaskImportancePicker from "./TaskImportancePicker";
import { joinTaskMarkdown, splitTaskMarkdown } from "./taskMarkdown";
import "./mascot-diary.css";
import "./task-editor.css";

const DiaryMarkdownEditor = lazy(() => import("./DiaryMarkdownEditor"));

type TaskInput = Pick<
  Task,
  | "title"
  | "notes"
  | "bucket"
  | "date"
  | "importance"
  | "reminderDate"
  | "reminderTime"
  | "reminderAdvance"
> &
  Partial<Pick<Task, "tagIds">>;

export default function TaskEditor({
  task,
  bucket: initialBucket,
  anchor,
  fromTrash = false,
  defaultReminderAdvance,
  tags,
  busy,
  onClose,
  onSave,
  onSaveTag,
}: {
  task?: Task;
  bucket: Bucket;
  anchor: string;
  fromTrash?: boolean;
  defaultReminderAdvance: number;
  tags: TaskTag[];
  busy: boolean;
  onClose: () => void;
  onSave: (input: TaskInput) => Promise<boolean>;
  onSaveTag: (draft: TaskTagDraft) => Promise<TaskTag>;
}) {
  const [initialDate] = useState(task?.date ?? anchor);
  const [bucket, setBucket] = useState(initialBucket);
  const [date, setDate] = useState(initialDate);
  const [dateValid, setDateValid] = useState(true);
  const [initialMarkdown] = useState(() =>
    joinTaskMarkdown(task?.title ?? "", task?.notes ?? ""),
  );
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [initialTagIds] = useState(() => task?.tagIds ?? []);
  const [tagIds, setTagIds] = useState(initialTagIds);
  const initialImportance = task?.importance ?? DEFAULT_TASK_IMPORTANCE;
  const [importance, setImportance] = useState(initialImportance);
  const [hasReminder, setHasReminder] = useState(Boolean(task?.reminderTime));
  const [initialReminder] = useState(
    `${task?.reminderDate || date}T${task?.reminderTime || "09:00"}`,
  );
  const [reminder, setReminder] = useState(initialReminder);
  const [reminderValid, setReminderValid] = useState(true);
  const [initialReminderAdvance] = useState(
    task?.reminderAdvance ?? defaultReminderAdvance,
  );
  const [reminderAdvance, setReminderAdvance] = useState(
    initialReminderAdvance,
  );
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingTag, setSavingTag] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const handledEscape = useRef<KeyboardEvent | null>(null);
  const bucketId = useId();
  const advanceId = useId();
  const locked = busy || saving || savingTag;
  const { title, notes } =
    task && markdown === initialMarkdown ? task : splitTaskMarkdown(markdown);
  const notesLength = [...notes].length;
  const lengthError =
    [...title].length > TASK_TITLE_LIMIT
      ? `计划第一行最多 ${TASK_TITLE_LIMIT} 字。`
      : notesLength > TASK_NOTES_LIMIT
        ? `计划正文最多 ${TASK_NOTES_LIMIT} 字，当前 ${notesLength} 字。`
        : "";
  const invalidReminder = hasReminder && !reminderValid;
  const validationError =
    lengthError ||
    (!dateValid && "请输入有效的计划日期。") ||
    (invalidReminder ? "请输入有效的提醒时间，或关闭飞书提醒。" : "");
  const feedback = validationError || (saveError ? "计划未保存，请重试。" : "");
  const closeError = title ? validationError : "请在第一行填写计划标题。";
  const closeLabel = saving ? "正在保存计划" : "关闭编辑";
  const tagsChanged =
    tagIds.length !== initialTagIds.length ||
    !tagIds.every((id) => initialTagIds.includes(id));
  const dirty =
    bucket !== initialBucket ||
    date !== initialDate ||
    !dateValid ||
    markdown !== initialMarkdown ||
    tagsChanged ||
    importance !== initialImportance ||
    hasReminder !== Boolean(task?.reminderTime) ||
    (hasReminder &&
      (reminder !== initialReminder ||
        reminderAdvance !== initialReminderAdvance ||
        invalidReminder));

  function changeDate(next: string) {
    if (next === date) return;
    setDate(next);
    setReminder((current) => next + current.slice(10));
  }

  function changeBucket(next: Bucket) {
    // Match dragging unless the user already chose a different start date.
    const defaultDate = (value: Bucket) =>
      value === initialBucket ? initialDate : anchor;
    if (date === defaultDate(bucket)) changeDate(defaultDate(next));
    setBucket(next);
  }

  function requestClose() {
    if (locked) return;
    if (!dirty) onClose();
    else if (closeError) setConfirmDiscard(true);
    else void saveAndClose();
  }

  async function saveTag(draft: TaskTagDraft) {
    setSavingTag(true);
    try {
      return await onSaveTag(draft);
    } finally {
      setSavingTag(false);
    }
  }

  async function saveAndClose() {
    setSaving(true);
    setSaveError(false);
    try {
      const saved = await onSave({
        title,
        notes,
        bucket,
        date,
        importance,
        reminderDate: hasReminder ? reminder.slice(0, 10) : "",
        reminderTime: hasReminder ? reminder.slice(11) : "",
        reminderAdvance: hasReminder ? reminderAdvance : 0,
        ...(tagsChanged ? { tagIds } : {}),
      });
      if (saved) onClose();
      else setSaveError(true);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        details.cancel();
        if (
          details.reason === "escape-key" &&
          details.event === handledEscape.current
        ) {
          return;
        }
        requestClose();
      }}
    >
      <DialogContent
        ref={setDialog}
        className="diary-dialog"
        showCloseButton={false}
        onKeyDownCapture={(event) => {
          if (event.key === "Escape") {
            // The slash menu handles Escape before the event reaches the editor.
            handledEscape.current = event.defaultPrevented
              ? event.nativeEvent
              : null;
          }
        }}
      >
        <div className="diary-dialog-form task-editor-form">
          <header className="diary-dialog-header task-editor-header">
            <DialogTitle className="truncate text-sm">
              {!fromTrash && (
                <span className="sr-only">{task ? "编辑" : "添加"}</span>
              )}
              {fromTrash ? "编辑计划" : PLAN_BUCKETS[bucket].name}
            </DialogTitle>
          </header>
          <TaskTagPicker
            tags={tags}
            value={tagIds}
            disabled={locked}
            saving={savingTag}
            onChange={setTagIds}
            onSaveTag={saveTag}
          />
          {!fromTrash && (
            <FieldGroup className="diary-dialog-schedule grid grid-cols-[2fr_3fr] gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={bucketId}>计划格</FieldLabel>
                <NativeSelect
                  id={bucketId}
                  className="w-full"
                  value={bucket}
                  disabled={locked}
                  onChange={(event) =>
                    changeBucket(event.target.value as Bucket)
                  }
                >
                  {BUCKET_ORDER.map((value) => (
                    <NativeSelectOption key={value} value={value}>
                      {PLAN_BUCKETS[value].name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <DatePicker
                label="计划日期"
                value={date}
                disabled={locked || Boolean(task?.recurringId)}
                onChange={changeDate}
                onValidityChange={setDateValid}
              />
            </FieldGroup>
          )}
          <div className="diary-dialog-body">
            <Suspense
              fallback={
                <p className="mascot-diary-status" role="status">
                  正在打开编辑器…
                </p>
              }
            >
              <DiaryMarkdownEditor
                markdown={initialMarkdown}
                label="计划"
                placeholder="第一行写计划标题，下一行写正文…"
                placeholderMode="doc"
                readOnly={busy || saving}
                dialog={dialog}
                onChange={setMarkdown}
              />
            </Suspense>
          </div>
          <div
            className="diary-dialog-controls task-editor-controls"
            role="group"
            aria-label="计划操作"
          >
            <TaskImportancePicker
              value={importance}
              onChange={setImportance}
              disabled={locked}
            />
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="飞书提醒"
                    title="飞书提醒"
                    data-configured={hasReminder || undefined}
                    disabled={locked}
                  />
                }
              >
                <Bell fill={hasReminder ? "currentColor" : "none"} />
              </PopoverTrigger>
              <PopoverContent
                align="end"
                keepMounted
                className="max-w-[calc(100vw-2rem)]"
              >
                <PopoverTitle>飞书提醒</PopoverTitle>
                <Label>
                  <Checkbox
                    checked={hasReminder}
                    onCheckedChange={(checked) => {
                      setHasReminder(checked);
                      if (!checked) setReminderValid(true);
                    }}
                    disabled={locked}
                  />
                  启用提醒
                </Label>
                {hasReminder && (
                  <FieldGroup className="gap-4">
                    <DatePicker
                      type="datetime"
                      label="提醒时间"
                      value={reminder}
                      disabled={locked}
                      onChange={setReminder}
                      onValidityChange={setReminderValid}
                    />
                    <Field>
                      <FieldLabel htmlFor={advanceId}>提前提醒</FieldLabel>
                      <ReminderAdvanceSelect
                        id={advanceId}
                        value={reminderAdvance}
                        disabled={locked}
                        onChange={setReminderAdvance}
                      />
                    </Field>
                  </FieldGroup>
                )}
              </PopoverContent>
            </Popover>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={closeLabel}
              title={closeLabel}
              disabled={locked}
              onClick={requestClose}
            >
              {saving ? <LoaderCircle className="spin" /> : <X />}
            </Button>
          </div>
          {(feedback || fromTrash) && (
            <footer className="diary-dialog-footer">
              {feedback && (
                <p className="mascot-diary-status" role="alert">
                  {feedback}
                </p>
              )}
              {saveError && (
                <Button
                  variant="ghost"
                  size="xs"
                  type="button"
                  disabled={locked}
                  onClick={() => setConfirmDiscard(true)}
                >
                  放弃修改
                </Button>
              )}
              {fromTrash && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    disabled={locked || !dirty || Boolean(closeError)}
                    onClick={() => void saveAndClose()}
                  >
                    保存修改
                  </Button>
                </div>
              )}
            </footer>
          )}
        </div>
      </DialogContent>
      {confirmDiscard && (
        <ConfirmDialog
          title="放弃未保存的修改？"
          description={`${closeError} 放弃后，这次编辑的内容将丢失。`.trim()}
          action="放弃修改"
          busy={locked}
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={onClose}
        />
      )}
    </Dialog>
  );
}
