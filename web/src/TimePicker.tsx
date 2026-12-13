import { useLayoutEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function TimeColumn({
  label,
  value,
  optionCount,
  disabled,
  isOptionDisabled,
  onChange,
}: {
  label: string;
  value: string;
  optionCount: number;
  disabled?: boolean;
  isOptionDisabled?: (value: string) => boolean;
  onChange: (value: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = list.current;
    const option = container?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (container && option) {
      container.scrollTop =
        option.offsetTop - (container.clientHeight - option.offsetHeight) / 2;
    }
  }, [value]);

  return (
    <div className="min-w-0">
      <div className="py-1 text-center text-xs text-muted-foreground">
        {label}
      </div>
      <ToggleGroup
        ref={list}
        aria-label={label}
        size="sm"
        orientation="vertical"
        loopFocus={false}
        disabled={disabled}
        value={value ? [value] : []}
        onValueChange={([next]) => {
          if (next) onChange(next);
        }}
        onKeyDown={(event) => {
          const { key } = event;
          if (
            !["ArrowUp", "ArrowDown", "Home", "End"].includes(key) ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey
          ) {
            return;
          }

          const options = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(
              "button:enabled",
            ),
          );
          const index = options.findIndex((option) => option === event.target);
          if (index < 0) return;

          event.preventDefault();
          event.preventBaseUIHandler();
          if (key === "Home") options[0]?.focus();
          else if (key === "End") options.at(-1)?.focus();
          else options[index + (key === "ArrowDown" ? 1 : -1)]?.focus();
        }}
        className="relative h-32 w-full items-stretch gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain rounded-(--radius-menu) p-(--spacing-menu-inset) min-[440px]:h-64"
      >
        {Array.from({ length: optionCount }, (_, index) => {
          const option = String(index).padStart(2, "0");
          return (
            <ToggleGroupItem
              key={option}
              value={option}
              tabIndex={option === value ? 0 : -1}
              disabled={isOptionDisabled?.(option)}
              className="min-w-0 rounded-(--radius-menu-item) px-0 tabular-nums"
            >
              {option}
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
    </div>
  );
}

export default function TimePicker({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hour, minute] = value.split(":");

  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-label={`选择${label}，当前为 ${value}`}
        render={
          <Button
            type="button"
            variant="outline"
            className="time-picker-trigger justify-between tabular-nums"
          />
        }
      >
        {value}
        <Clock data-icon="inline-end" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={label}
        className="time-picker max-h-(--available-height) w-40 gap-2 overflow-y-auto rounded-(--radius-menu) p-(--spacing-picker-inset)"
      >
        <FieldGroup className="grid grid-cols-2 gap-2">
          <TimeColumn
            label="小时"
            value={hour}
            optionCount={24}
            onChange={(next) => onChange(`${next}:${minute}`)}
          />
          <TimeColumn
            label="分钟"
            value={minute}
            optionCount={60}
            onChange={(next) => onChange(`${hour}:${next}`)}
          />
        </FieldGroup>
        <Button
          type="button"
          size="sm"
          className="rounded-(--radius-picker-item)"
          onClick={() => setOpen(false)}
        >
          完成
        </Button>
      </PopoverContent>
    </Popover>
  );
}
