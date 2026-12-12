import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Children, isValidElement, useState } from "react";
import { CalendarDays } from "lucide-react";
import { DateTime } from "luxon";
import {
  DropdownNav,
  useDayPicker,
  type DropdownNavProps,
  type DropdownProps,
} from "react-day-picker";
import { zhCN } from "react-day-picker/locale";

const diaryTimeZone = "Asia/Shanghai";
const diaryDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: diaryTimeZone,
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "long",
});

function DiaryCalendarDropdowns({ children, ...props }: DropdownNavProps) {
  const controls = Children.toArray(children);
  const month = controls.find(
    (child) => isValidElement(child) && child.type === DiaryMonthSelect,
  );
  return (
    <DropdownNav {...props}>
      {month}
      {controls.filter((child) => child !== month)}
    </DropdownNav>
  );
}

function DiaryMonthSelect(props: DropdownProps) {
  return <DiaryCalendarSelect {...props} part="month" />;
}

function DiaryYearSelect(props: DropdownProps) {
  return <DiaryCalendarSelect {...props} part="year" />;
}

function DiaryCalendarSelect({
  part,
  options,
  disabled,
  "aria-label": label,
}: DropdownProps & { part: "month" | "year" }) {
  const { months, goToMonth } = useDayPicker();
  const month = DateTime.fromJSDate(months[0].date, { zone: diaryTimeZone });
  const isMonth = part === "month";
  return (
    <Select
      items={options}
      value={isMonth ? month.month - 1 : month.year}
      disabled={disabled}
      onValueChange={(value) => {
        if (value === null) return;
        const nextMonth = month.set(
          isMonth ? { month: value + 1 } : { year: value },
        );
        goToMonth(nextMonth.toJSDate());
      }}
    >
      <SelectTrigger
        size="sm"
        className="shrink-0 gap-1 border-0 px-1 font-medium shadow-none hover:bg-muted aria-expanded:bg-muted dark:bg-transparent dark:hover:bg-muted dark:aria-expanded:bg-muted"
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="max-h-[min(16rem,var(--available-height))] min-w-24"
      >
        <SelectGroup>
          {options?.map(({ value, label, disabled }) => (
            <SelectItem key={value} value={value} disabled={disabled}>
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export default function DiaryDatePicker({
  date,
  today,
  disabled,
  onChange,
}: {
  date: string;
  today: string;
  disabled?: boolean;
  onChange: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const calendarDate = DateTime.fromISO(date, {
    zone: diaryTimeZone,
  }).toJSDate();
  const end = DateTime.fromISO(today, { zone: diaryTimeZone }).toJSDate();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={disabled}
            focusableWhenDisabled
            aria-label={`选择日记日期，当前为 ${date}`}
          />
        }
      >
        {diaryDateFormatter.format(calendarDate)}
        <CalendarDays data-icon="inline-end" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-fit max-w-[calc(100vw-2rem)] rounded-lg border border-border p-0 shadow-sm ring-0"
        aria-label="选择日记日期"
      >
        <Calendar
          className="p-(--calendar-padding) [--calendar-padding:--spacing(2.5)] [--cell-size:--spacing(7)] [&_nav>button]:rounded-[max(0px,var(--radius-lg)-var(--calendar-padding)-1px)]"
          mode="single"
          required
          captionLayout="dropdown"
          reverseYears
          components={{
            DropdownNav: DiaryCalendarDropdowns,
            MonthsDropdown: DiaryMonthSelect,
            YearsDropdown: DiaryYearSelect,
          }}
          timeZone={diaryTimeZone}
          locale={zhCN}
          selected={calendarDate}
          defaultMonth={calendarDate}
          startMonth={DateTime.fromISO("0001-01-01", {
            zone: diaryTimeZone,
          }).toJSDate()}
          endMonth={end}
          disabled={{ after: end }}
          onSelect={(day) => {
            setOpen(false);
            onChange(
              DateTime.fromJSDate(day, { zone: diaryTimeZone }).toFormat(
                "yyyy-MM-dd",
              ),
            );
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
