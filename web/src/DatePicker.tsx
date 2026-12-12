import { beijingDate } from "../../shared/planDates.mts";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { zhCN } from "react-day-picker/locale";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const zone = "Asia/Shanghai";
const formats = {
  date: ["yyyy/MM/dd", "yyyy-MM-dd"],
  month: ["yyyy年MM月", "yyyy-MM", "yyyy/MM"],
  datetime: ["yyyy/MM/dd HH:mm", "yyyy-MM-dd HH:mm", "yyyy-MM-dd'T'HH:mm"],
} as const;
const valueFormats = {
  date: "yyyy-MM-dd",
  month: "yyyy-MM",
  datetime: "yyyy-MM-dd'T'HH:mm",
} as const;

type CalendarType = keyof typeof formats;

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  hideLabel?: boolean;
  placeholder?: string;
  required?: boolean;
} & (
  | { type: "time"; onValidityChange?: never }
  | { type?: CalendarType; onValidityChange?: (valid: boolean) => void }
);

function inRange(date: string, min?: string, max?: string) {
  return (!min || date >= min) && (!max || date <= max);
}

function clampDateTime(date: string, min?: string, max?: string) {
  return min && date < min ? min : max && date > max ? max : date;
}

function parse(text: string, type: CalendarType) {
  for (const format of formats[type]) {
    const date = DateTime.fromFormat(text, format, { zone });
    if (date.isValid && date.year >= 1 && date.year <= 9999) {
      return date.toFormat(valueFormats[type]);
    }
  }
  return "";
}

function MonthPicker({
  value,
  min,
  max,
  choose,
}: {
  value: string;
  min?: string;
  max?: string;
  choose: (month: string) => void;
}) {
  const [year, setYear] = useState(() => (value || beijingDate()).slice(0, 4));
  const validYear = /^\d{1,4}$/.test(year) && Number(year) >= 1;
  return (
    <>
      <Input
        type="number"
        className="rounded-(--radius-picker-item)"
        aria-label="年份"
        min={min ? Number(min.slice(0, 4)) : 1}
        max={max ? Number(max.slice(0, 4)) : 9999}
        value={year}
        onChange={(event) => setYear(event.target.value)}
      />
      <div className="grid grid-cols-3 gap-1">
        {Array.from({ length: 12 }, (_, index) => {
          const month = index + 1;
          const key = `${year.padStart(4, "0")}-${String(month).padStart(2, "0")}`;
          return (
            <Button
              key={month}
              variant={key === value ? "default" : "ghost"}
              size="sm"
              className="rounded-(--radius-picker-item)"
              aria-pressed={key === value}
              disabled={!validYear || !inRange(key, min, max)}
              onClick={() => choose(key)}
            >
              {month}月
            </Button>
          );
        })}
      </div>
    </>
  );
}

function TimeColumn({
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
  disabled: boolean;
  isOptionDisabled: (value: string) => boolean;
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
              disabled={isOptionDisabled(option)}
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

export default function DatePicker({ type = "date", ...props }: Props) {
  const id = useId();
  if (type === "time") {
    const {
      label,
      hideLabel,
      value,
      min,
      max,
      disabled,
      required = true,
      onChange,
    } = props;
    return (
      <Field className="date-picker-field" data-disabled={disabled}>
        {!hideLabel && <FieldLabel htmlFor={id}>{label}</FieldLabel>}
        <Input
          id={id}
          type="time"
          aria-label={hideLabel ? label : undefined}
          value={value}
          disabled={disabled}
          required={required}
          min={min}
          max={max}
          onChange={(event) => {
            if (event.target.validity.valid) onChange(event.target.value);
          }}
        />
      </Field>
    );
  }
  return <CalendarField {...props} type={type} id={id} />;
}

function CalendarField({
  id,
  type,
  label,
  value,
  min,
  max,
  disabled,
  hideLabel,
  placeholder,
  required = true,
  onChange,
  onValidityChange,
}: Props & { id: string; type: CalendarType }) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ value: string; text: string }>();
  const text =
    draft?.value === value
      ? draft.text
      : value
        ? DateTime.fromISO(value, { zone }).toFormat(formats[type][0])
        : "";
  const parsed = parse(text, type);
  const error =
    text && !parsed
      ? "请输入有效的日期或时间"
      : parsed && !inRange(parsed, min, max)
        ? "请选择可用范围内的日期"
        : "";
  const valid = !error && (!required || Boolean(parsed));
  useLayoutEffect(() => {
    input.current?.setCustomValidity(error);
    onValidityChange?.(valid);
  }, [error, onValidityChange, valid]);
  const selected = value ? DateTime.fromISO(value, { zone }) : undefined;
  const currentDay = beijingDate();
  const start = min ? DateTime.fromISO(min, { zone }) : undefined;
  const end = max ? DateTime.fromISO(max, { zone }) : undefined;
  const selectedDate = value.slice(0, 10);
  const hours = value.slice(11, 13);
  const minutes = value.slice(14, 16);

  function selectDay(day?: Date) {
    if (!day) return;
    const date = DateTime.fromJSDate(day, { zone }).toFormat("yyyy-MM-dd");
    if (type === "datetime") {
      const time = value.slice(11, 16) || "00:00";
      setDraft(undefined);
      onChange(clampDateTime(`${date}T${time}`, min, max));
    } else {
      choose(date);
    }
  }

  function choose(next: string) {
    setDraft(undefined);
    onChange(next);
    setOpen(false);
  }

  function changeTime(nextHours: string, nextMinutes: string) {
    const next = `${selectedDate}T${nextHours}:${nextMinutes}`;
    setDraft(undefined);
    onChange(clampDateTime(next, min, max));
  }

  return (
    <Field
      className="date-picker-field"
      data-invalid={Boolean(error)}
      data-disabled={disabled}
    >
      {!hideLabel && <FieldLabel htmlFor={id}>{label}</FieldLabel>}
      <Popover open={open && !disabled} onOpenChange={setOpen}>
        <InputGroup data-disabled={disabled}>
          <InputGroupInput
            id={id}
            ref={input}
            aria-label={hideLabel ? label : undefined}
            aria-invalid={Boolean(error)}
            placeholder={placeholder ?? formats[type][0].toUpperCase()}
            value={text}
            disabled={disabled}
            required={required}
            onClick={() => setOpen(true)}
            onChange={(event) => {
              const text = event.target.value;
              const next = parse(text, type);
              const valid = Boolean(next) && inRange(next, min, max);
              const empty = !text && !required;
              setDraft({ value: valid || empty ? next : value, text });
              if ((valid || empty) && next !== value) onChange(next);
            }}
            onBlur={() => {
              if (!error) setDraft(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
              if (event.key === "ArrowDown" && event.altKey) {
                event.preventDefault();
                setOpen(true);
              }
            }}
          />
          <InputGroupAddon align="inline-end">
            <PopoverTrigger
              render={
                <InputGroupButton
                  size="icon-xs"
                  disabled={disabled}
                  aria-label={`选择${label}`}
                />
              }
            >
              <CalendarDays />
            </PopoverTrigger>
          </InputGroupAddon>
        </InputGroup>
        <PopoverContent
          align={type === "datetime" ? "end" : "start"}
          className="max-h-(--available-height) w-fit max-w-[calc(100vw-2rem)] gap-2 overflow-y-auto rounded-(--radius-menu) p-(--spacing-picker-inset)"
          aria-label={label}
          initialFocus={false}
        >
          {type === "month" ? (
            <MonthPicker value={value} min={min} max={max} choose={choose} />
          ) : (
            <>
              <div className="flex flex-col min-[440px]:flex-row">
                <Calendar
                  className="mx-auto shrink-0"
                  mode="single"
                  timeZone={zone}
                  locale={zhCN}
                  selected={selected?.toJSDate()}
                  defaultMonth={selected?.toJSDate()}
                  startMonth={start?.toJSDate()}
                  endMonth={end?.toJSDate()}
                  disabled={[
                    ...(start
                      ? [{ before: start.startOf("day").toJSDate() }]
                      : []),
                    ...(end ? [{ after: end.startOf("day").toJSDate() }] : []),
                  ]}
                  onSelect={selectDay}
                />
                {type === "datetime" && (
                  <FieldGroup className="grid grid-cols-2 gap-2 border-t border-border p-2 min-[440px]:w-32 min-[440px]:border-t-0 min-[440px]:border-l">
                    <TimeColumn
                      label="小时"
                      value={hours}
                      optionCount={24}
                      disabled={!selected?.isValid}
                      isOptionDisabled={(option) =>
                        !clampDateTime(
                          `${selectedDate}T${option}:${minutes}`,
                          min,
                          max,
                        ).startsWith(`${selectedDate}T${option}:`)
                      }
                      onChange={(next) => changeTime(next, minutes)}
                    />
                    <TimeColumn
                      label="分钟"
                      value={minutes}
                      optionCount={60}
                      disabled={!selected?.isValid}
                      isOptionDisabled={(option) =>
                        !inRange(`${selectedDate}T${hours}:${option}`, min, max)
                      }
                      onChange={(next) => changeTime(hours, next)}
                    />
                  </FieldGroup>
                )}
              </div>
              {type === "datetime" ? (
                <div className="flex justify-end border-t border-border pt-2">
                  <Button
                    size="sm"
                    type="button"
                    className="rounded-(--radius-picker-item)"
                    onClick={() => setOpen(false)}
                  >
                    完成
                  </Button>
                </div>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-(--radius-picker-item)"
                  disabled={!inRange(currentDay, min, max)}
                  onClick={() => choose(currentDay)}
                >
                  今天
                </Button>
              )}
            </>
          )}
        </PopoverContent>
      </Popover>
    </Field>
  );
}
