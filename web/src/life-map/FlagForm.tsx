import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogFooter } from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  PLAN_BUCKETS,
  TASK_TITLE_LIMIT,
  type Board,
  type LifeMapFlag,
} from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";
import DatePicker from "../DatePicker";
import SelectField from "../SelectField";

export type FlagChanges = Partial<
  Pick<
    LifeMapFlag,
    "title" | "targetOn" | "y" | "taskId" | "diaryId" | "completedOn"
  >
>;

export default function FlagForm({
  flag,
  targetOn,
  board,
  busy,
  onSubmit,
  onCancel,
}: {
  flag: LifeMapFlag | null;
  targetOn: string;
  board: Board | null;
  busy: boolean;
  onSubmit: (values: FlagChanges) => void;
  onCancel: () => void;
}) {
  const [target, setTarget] = useState(targetOn);
  const [validTarget, setValidTarget] = useState(true);
  const [title, setTitle] = useState(flag?.title ?? "");
  const [taskId, setTaskId] = useState(flag?.taskId ?? "");
  const [date, setDate] = useState(flag?.completedOn ?? null);
  const [validDate, setValidDate] = useState(true);
  const tasks = Object.values(board?.buckets ?? {}).flat();
  const options = tasks.map((task) => ({
    value: task.id,
    label: `${task.done ? "已完成" : PLAN_BUCKETS[task.bucket].name} · ${task.title}`,
  }));
  if (flag?.taskId && !tasks.some((task) => task.id === flag.taskId))
    options.push({ value: flag.taskId, label: flag.taskTitle! });
  const invalid = [...title.trim()].length > TASK_TITLE_LIMIT;
  const today = beijingDate();
  const disabled =
    busy ||
    invalid ||
    !title.trim() ||
    !validTarget ||
    (!taskId && !!date && !validDate);

  return (
    <form
      className="map-flag-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        onSubmit({
          title: title.trim(),
          targetOn: target,
          taskId: taskId || null,
          completedOn: taskId ? undefined : date,
        });
      }}
    >
      <FieldGroup className="gap-4">
        <Field data-invalid={invalid} className="gap-2">
          <FieldLabel htmlFor="flag-title">我的目标</FieldLabel>
          <Input
            id="flag-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={busy}
            placeholder="比如，去山顶看一次日出"
            required
            aria-invalid={invalid}
          />
          {invalid && <FieldError>目标最多 {TASK_TITLE_LIMIT} 个字</FieldError>}
        </Field>
        <DatePicker
          label="目标日期"
          required
          value={target}
          min={targetOn < today ? targetOn : today}
          disabled={busy || targetOn < today}
          onChange={setTarget}
          onValidityChange={setValidTarget}
        />
        {!!options.length && (
          <Field className="gap-2">
            <FieldLabel htmlFor="flag-task">关联看板计划（选填）</FieldLabel>
            <SelectField
              id="flag-task"
              disabled={busy}
              value={taskId}
              items={[{ value: "", label: "不关联，手动标记达成" }, ...options]}
              onValueChange={(next) => {
                if (
                  !title.trim() ||
                  title === tasks.find((t) => t.id === taskId)?.title
                )
                  setTitle(tasks.find((t) => t.id === next)?.title ?? title);
                setTaskId(next);
              }}
            />
            {taskId && (
              <FieldDescription>
                达成状态会跟随这项计划的勾选情况。
              </FieldDescription>
            )}
          </Field>
        )}
        {!taskId && (
          <>
            <Field orientation="horizontal" className="gap-2">
              <Checkbox
                id="flag-reached"
                checked={!!date}
                disabled={busy}
                onCheckedChange={(checked) => setDate(checked ? today : null)}
              />
              <FieldLabel htmlFor="flag-reached">已达成</FieldLabel>
            </Field>
            {date && (
              <DatePicker
                label="达成日期"
                value={date}
                max={today}
                onChange={setDate}
                disabled={busy}
                onValidityChange={setValidDate}
              />
            )}
          </>
        )}
      </FieldGroup>
      <DialogFooter className="flex-row justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={busy}
        >
          取消
        </Button>
        <Button type="submit" disabled={disabled}>
          {busy ? "正在保存…" : flag ? "保存修改" : "插上小旗"}
        </Button>
      </DialogFooter>
    </form>
  );
}
