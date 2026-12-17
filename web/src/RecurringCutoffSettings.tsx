import LazySection, { LoadFailure } from "./LazySection";
import { lazy, useId, useState, type FormEvent } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
const DatePicker = lazy(() => import("./DatePicker"));

export default function RecurringCutoffSettings({
  cutoffTime,
  disabled,
  onSave,
}: {
  cutoffTime?: string;
  disabled: boolean;
  onSave: (cutoffTime: string) => Promise<boolean>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSave(time)) setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setTime(cutoffTime ?? "");
        setOpen(next);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="每日任务过期设置"
            title={
              cutoffTime
                ? `每日任务次日 ${cutoffTime} 过期`
                : "每日任务过期设置"
            }
            disabled={disabled || !cutoffTime}
          />
        }
      >
        <Settings2 />
      </PopoverTrigger>
      <PopoverContent align="end" className="max-w-[calc(100vw-2rem)]">
        <PopoverHeader>
          <PopoverTitle>每日任务过期时间</PopoverTitle>
          <PopoverDescription>
            持久计划的每日任务到点后切换到新一天，到点前完成仍计入原日期。
          </PopoverDescription>
        </PopoverHeader>
        <form onSubmit={(event) => void submit(event)}>
          <FieldGroup className="gap-3">
            <Field data-disabled={disabled}>
              <FieldLabel htmlFor={id}>次日过期时间（北京时间）</FieldLabel>
              <LazySection
                fallback={<span role="status">正在加载时间…</span>}
                failure={<LoadFailure compact />}
              >
                <DatePicker
                  type="time"
                  id={id}
                  label="次日过期时间（北京时间）"
                  value={time}
                  disabled={disabled}
                  onChange={setTime}
                />
              </LazySection>
            </Field>
            <Button
              type="submit"
              disabled={disabled || !time || time === cutoffTime}
            >
              保存
            </Button>
          </FieldGroup>
        </form>
      </PopoverContent>
    </Popover>
  );
}
