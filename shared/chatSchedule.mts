import type { ChatSchedule, MascotDiarySchedule } from "./contracts";
import { addDays, beijingDate } from "./planDates.mts";

export function beijingTime(now: Date) {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(11, 16);
}

// Weekdays use ISO numbers (Monday = 1, Sunday = 7).
export function weekday(date: string) {
  return new Date(date).getUTCDay() || 7;
}

function monthlyDate(date: string, day: number, offset: number) {
  const last = new Date(date);
  last.setUTCMonth(last.getUTCMonth() + offset + 1, 0);
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

// The first occurrence strictly after now, also used when resuming a paused task.
export function nextChatRun(schedule: ChatSchedule, now: Date): string | null {
  const at = (date: string) => new Date(`${date}T${schedule.time}:00+08:00`);
  if (schedule.repeat === "once") {
    const once = at(schedule.date);
    return once > now ? once.toISOString() : null;
  }
  const today = beijingDate(now);
  if (schedule.repeat === "monthly") {
    const current = at(monthlyDate(today, schedule.day, 0));
    return (
      current > now ? current : at(monthlyDate(today, schedule.day, 1))
    ).toISOString();
  }
  const start = at(today) > now ? 0 : 1;
  for (let i = start; i < start + 7; i++) {
    const date = addDays(today, i);
    if (schedule.repeat === "weekdays" && weekday(date) > 5) continue;
    if (
      schedule.repeat === "weekly" &&
      !schedule.weekdays.includes(weekday(date))
    )
      continue;
    return at(date).toISOString();
  }
  return null;
}

export function diarySchedule(diary: MascotDiarySchedule): ChatSchedule {
  return { ...(diary.rule ?? { repeat: "daily" }), time: diary.time };
}

// Allow a missed run later the same day, but never backfill an earlier date.
export function diaryNextRun(diary: MascotDiarySchedule) {
  if (!diary.enabled) return null;
  const day = diary.state === "idle" ? diary.date : addDays(diary.date, 1);
  const start = Date.parse(`${day}T00:00:00+08:00`);
  return nextChatRun(diarySchedule(diary), new Date(start - 1));
}
