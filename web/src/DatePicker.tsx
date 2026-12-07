import { useId, useLayoutEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { zhCN } from "react-day-picker/locale";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Field, FieldLabel } from "@/components/ui/field";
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
import { today } from "./api";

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
  type?: CalendarType | "time";
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  hideLabel?: boolean;
  placeholder?: string;
  required?: boolean;
};

function inRange(date: string, min?: string, max?: string) {
  return (!min || date >= min) && (!max || date <= max);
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
  const [year, setYear] = useState(() => (value || today()).slice(0, 4));
  const validYear = /^\d{1,4}$/.test(year) && Number(year) >= 1;
  return (
    <>
      <Input
        type="number"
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
  useLayoutEffect(() => {
    input.current?.setCustomValidity(error);
  }, [error]);
  const selected = value ? DateTime.fromISO(value, { zone }) : undefined;
  const currentDay = today();
  const start = min ? DateTime.fromISO(min, { zone }) : undefined;
  const end = max ? DateTime.fromISO(max, { zone }) : undefined;

  function selectDay(day?: Date) {
    if (!day) return;
    const date = DateTime.fromJSDate(day, { zone }).toFormat("yyyy-MM-dd");
    if (type === "datetime") {
      const time = value.slice(11, 16) || "00:00";
      const next = `${date}T${time}`;
      const bounded = min && next < min ? min : max && next > max ? max : next;
      setDraft(undefined);
      onChange(bounded);
    } else {
      choose(date);
    }
  }

  function choose(next: string) {
    setDraft(undefined);
    onChange(next);
    setOpen(false);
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
          align="start"
          className="w-fit max-w-[calc(100vw-2rem)] gap-2 p-2"
          aria-label={label}
          initialFocus={false}
        >
          {type === "month" ? (
            <MonthPicker value={value} min={min} max={max} choose={choose} />
          ) : (
            <>
              <Calendar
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
              {type === "datetime" ? (
                <Input
                  type="time"
                  aria-label="时间"
                  value={value.slice(11, 16)}
                  disabled={!selected}
                  onChange={(event) => {
                    const time = event.target.value;
                    const next = `${value.slice(0, 10)}T${time}`;
                    if (time && inRange(next, min, max)) {
                      setDraft(undefined);
                      onChange(next);
                    }
                  }}
                />
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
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
