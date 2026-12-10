import { PLAN_BUCKETS, type Task } from "./contracts.ts";

const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function beijingDate(now = new Date()): string {
  const parts = calendar.formatToParts(now);
  return ["year", "month", "day"]
    .map((type) =>
      parts
        .find((part) => part.type === type)!
        .value.padStart(type === "year" ? 4 : 2, "0"),
    )
    .join("-");
}

// Calendar dates are YYYY-MM-DD, independent of the device's time zone.
export function addDays(date: string, days: number): string {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function inclusiveDays(start: string, end: string): number {
  return (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
}

export function taskDeadline({
  bucket,
  date,
  deadline,
}: Pick<Task, "bucket" | "date" | "deadline">): string {
  if (bucket === "today") return date;
  return deadline ?? addDays(date, PLAN_BUCKETS[bucket].days - 1);
}

export function reminderAt(task: Task) {
  if (!task.reminderTime) return NaN;
  return (
    Date.parse(
      `${task.reminderDate || task.date}T${task.reminderTime}:00+08:00`,
    ) -
    (task.reminderAdvance ?? 0) * 60_000
  );
}
