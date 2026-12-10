import { addDays, inclusiveDays } from "../../shared/planDates.mts";
import { useId, useState } from "react";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RECURRING_MAX_DAYS } from "../../shared/contracts";
import DatePicker from "./DatePicker";

const durationModes = [
  { value: "days", label: "坚持多少天" },
  { value: "date", label: "坚持到某天" },
] as const;
type DurationMode = (typeof durationModes)[number]["value"];

export function useRecurringSchedule(initialStart: string, initialEnd: string) {
  const [start, setStart] = useState(initialStart);
  const [startValid, setStartValid] = useState(true);
  const [endDate, setEndDate] = useState(initialEnd);
  const [endValid, setEndValid] = useState(true);
  const [days, setDays] = useState(() =>
    inclusiveDays(initialStart, initialEnd),
  );
  const [mode, setMode] = useState<DurationMode>("days");
  const daysValid =
    Number.isInteger(days) && days >= 1 && days <= RECURRING_MAX_DAYS;
  const latestEnd = addDays(start, RECURRING_MAX_DAYS - 1);
  const validEnd = endValid && endDate >= start && endDate <= latestEnd;
  const end =
    mode === "date" ? endDate : daysValid ? addDays(start, days - 1) : "";

  let error = "";
  if (!startValid) error = "请选择有效的开始日期。";
  else if (mode === "days" && !daysValid)
    error = `坚持天数需要在 1–${RECURRING_MAX_DAYS} 天之间。`;
  else if (mode === "date" && !validEnd) error = "请选择有效的截止日期。";

  function changeMode(next: DurationMode) {
    if (next === "date" && end) setEndDate(end);
    if (next === "days" && validEnd) setDays(inclusiveDays(start, endDate));
    setMode(next);
  }

  return {
    start,
    end,
    error,
    mode,
    days,
    daysValid,
    endDate,
    latestEnd,
    setStart,
    setStartValid,
    setEndDate,
    setEndValid,
    setDays,
    changeMode,
  };
}

export default function RecurringScheduleFields({
  schedule,
  minStart,
  lockStart = false,
  busy,
  className,
}: {
  schedule: ReturnType<typeof useRecurringSchedule>;
  minStart?: string;
  lockStart?: boolean;
  busy: boolean;
  className?: string;
}) {
  const modeId = useId();
  const daysId = useId();

  return (
    <FieldGroup className={className}>
      <DatePicker
        label="开始日期"
        min={minStart}
        disabled={busy || lockStart}
        value={schedule.start}
        onChange={schedule.setStart}
        onValidityChange={schedule.setStartValid}
      />
      <Field>
        <FieldLabel htmlFor={modeId}>持续方式</FieldLabel>
        <Select
          items={durationModes}
          value={schedule.mode}
          disabled={busy}
          onValueChange={(value) => {
            if (value !== null) schedule.changeMode(value);
          }}
        >
          <SelectTrigger id={modeId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" alignItemWithTrigger={false}>
            <SelectGroup>
              {durationModes.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      {schedule.mode === "days" ? (
        <Field data-invalid={!schedule.daysValid}>
          <FieldLabel htmlFor={daysId}>坚持天数</FieldLabel>
          <Input
            id={daysId}
            type="number"
            min={1}
            max={RECURRING_MAX_DAYS}
            value={schedule.days || ""}
            disabled={busy}
            aria-invalid={!schedule.daysValid}
            onChange={(event) => schedule.setDays(Number(event.target.value))}
          />
        </Field>
      ) : (
        <DatePicker
          label="截止日期"
          min={schedule.start}
          max={schedule.latestEnd}
          value={schedule.endDate}
          disabled={busy}
          onChange={schedule.setEndDate}
          onValidityChange={schedule.setEndValid}
        />
      )}
    </FieldGroup>
  );
}
