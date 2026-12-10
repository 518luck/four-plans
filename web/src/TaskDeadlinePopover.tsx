import {
  addDays,
  inclusiveDays,
  taskDeadline,
} from "../../shared/planDates.mts";
import { dateLabel } from "./dateLabels";
import { useId, useState, type FormEvent } from "react";
import { CalendarDays, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { Task } from "./api";
import { Clock3 } from "./icons";

export default function TaskDeadlinePopover({
  task,
  anchor,
  disabled,
  onSave,
}: {
  task: Task;
  anchor: string;
  disabled: boolean;
  onSave: (deadline: string) => Promise<boolean>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const deadline = taskDeadline(task);
  const remaining = inclusiveDays(anchor, deadline);
  const minimum = Math.max(1, inclusiveDays(anchor, task.date));
  const maximum = inclusiveDays(anchor, "9999-12-31");
  const days = Number(value);
  const stepFrom = value && Number.isInteger(days) ? days : remaining;
  const nextDeadline =
    Number.isInteger(days) && days >= minimum && days <= maximum
      ? addDays(anchor, days - 1)
      : undefined;
  const canSave =
    !disabled && nextDeadline !== undefined && nextDeadline !== deadline;

  function stepDays(offset: number) {
    setValue(String(Math.min(maximum, Math.max(minimum, stepFrom + offset))));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave && nextDeadline) {
      if (await onSave(nextDeadline)) setOpen(false);
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setValue(String(remaining));
        setOpen(next);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="task-days-remaining"
            title={`${dateLabel(deadline)}截止，点击修改`}
            aria-label={`${task.title}，剩余 ${remaining} 天，修改剩余天数`}
            disabled={disabled}
          />
        }
      >
        <Clock3 data-icon="inline-start" aria-hidden="true" />
        <span>
          <span className="task-days-remaining-prefix">剩余 </span>
          {`${remaining} 天`}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="w-60 max-w-[calc(100vw-2rem)] gap-2.5 p-3"
      >
        <PopoverHeader className="flex-row items-center justify-between">
          <PopoverTitle>剩余天数</PopoverTitle>
          <span className="text-xs text-muted-foreground">含今天</span>
        </PopoverHeader>
        <form onSubmit={(event) => void submit(event)}>
          <FieldGroup className="gap-2.5">
            <Field data-disabled={disabled}>
              <FieldLabel htmlFor={id} className="sr-only">
                剩余天数（含今天）
              </FieldLabel>
              <InputGroup className="task-deadline-stepper h-11">
                <InputGroupInput
                  id={id}
                  type="number"
                  inputMode="numeric"
                  min={minimum}
                  max={maximum}
                  step={1}
                  value={value}
                  disabled={disabled}
                  required
                  onChange={(event) => setValue(event.target.value)}
                />
                <InputGroupAddon align="inline-start">
                  <InputGroupButton
                    size="icon-sm"
                    variant="outline"
                    aria-label="减少一天"
                    disabled={disabled || stepFrom <= minimum}
                    onClick={() => stepDays(-1)}
                  >
                    <Minus aria-hidden="true" />
                  </InputGroupButton>
                </InputGroupAddon>
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    size="icon-sm"
                    variant="outline"
                    aria-label="增加一天"
                    disabled={disabled || stepFrom >= maximum}
                    onClick={() => stepDays(1)}
                  >
                    <Plus aria-hidden="true" />
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </Field>
            <div className="flex items-center justify-between gap-2">
              <p
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
                aria-live="polite"
              >
                {nextDeadline ? (
                  <>
                    <CalendarDays
                      className="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <time dateTime={nextDeadline} title="北京时间">
                      {nextDeadline.slice(0, 4) !== anchor.slice(0, 4) &&
                        `${nextDeadline.slice(0, 4)}年`}
                      {dateLabel(nextDeadline)}截止
                    </time>
                  </>
                ) : days < minimum ? (
                  `最少 ${minimum} 天`
                ) : (
                  "请输入有效天数"
                )}
              </p>
              <Button
                type="submit"
                size="xs"
                variant={canSave ? "default" : "ghost"}
                disabled={!canSave}
              >
                保存
              </Button>
            </div>
          </FieldGroup>
        </form>
      </PopoverContent>
    </Popover>
  );
}
