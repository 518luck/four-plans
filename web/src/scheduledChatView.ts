import type {
  ChatSchedule,
  MascotDiarySchedule,
  ScheduledChat,
  ScheduledChatInput,
} from "../../shared/contracts";
import { beijingTime, weekday } from "../../shared/chatSchedule.mts";
import { addDays, beijingDate } from "../../shared/planDates.mts";

export const repeats = [
  { value: "once", label: "一次" },
  { value: "daily", label: "每天" },
  { value: "weekdays", label: "周一至周五" },
  { value: "weekly", label: "每周" },
  { value: "monthly", label: "每月" },
] as const;

export const notifications = [
  { value: "important", label: "重要更新" },
  { value: "always", label: "每次运行" },
  { value: "off", label: "关闭" },
] as const satisfies readonly {
  value: ScheduledChatInput["notification"];
  label: string;
}[];

export const dayNames = ["一", "二", "三", "四", "五", "六", "日"];

export function runPreview(text: string) {
  return text
    .trimStart()
    .split("\n", 1)[0]
    .replace(/^#+\s*|\*\*|`/g, "")
    .trim();
}

export function changeRepeat(
  repeat: ChatSchedule["repeat"],
  time: string,
  now = new Date(),
): ChatSchedule {
  const date = beijingDate(now);
  switch (repeat) {
    case "once":
      return {
        repeat,
        time,
        date: time > beijingTime(now) ? date : addDays(date, 1),
      };
    case "weekly":
      return { repeat, time, weekdays: [weekday(date)] };
    case "monthly":
      return { repeat, time, day: Number(date.slice(-2)) };
    default:
      return { repeat, time };
  }
}

export function repeatLabel(schedule: ChatSchedule) {
  if (schedule.repeat === "weekly")
    return "每周" + schedule.weekdays.map((n) => dayNames[n - 1]).join("、");
  if (schedule.repeat === "monthly") return `每月 ${schedule.day} 日`;
  return repeats.find(({ value }) => value === schedule.repeat)!.label;
}

export const states = {
  active: "已安排",
  paused: "已暂停",
  completed: "已结束",
};

export function formatRunTime(value: string, today = beijingDate()) {
  const timestamp = new Date(value);
  const date = beijingDate(timestamp);
  const label =
    date === today
      ? "今天"
      : date === addDays(today, 1)
        ? "明天"
        : date === addDays(today, -1)
          ? "昨天"
          : date.slice(0, 4) === today.slice(0, 4)
            ? date.slice(5)
            : date;
  return `${label} ${beijingTime(timestamp)}`;
}

export function nextRunLabel(task: ScheduledChat) {
  if (task.lastStatus === "running") return "运行中";
  if (!task.nextRunAt) return states[task.state];
  return Date.parse(task.nextRunAt) <= Date.now()
    ? "即将运行"
    : formatRunTime(task.nextRunAt);
}

export function diaryNextRun(diary: MascotDiarySchedule) {
  if (!diary.enabled) return null;
  const date = diary.state === "idle" ? diary.date : addDays(diary.date, 1);
  return new Date(`${date}T${diary.time}:00+08:00`).toISOString();
}
