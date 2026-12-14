import type { HealthRecord, HealthWeek } from "../../shared/health";
import { addDays } from "../../shared/planDates.mts";

export const healthLabels = { sleep: "睡眠", mood: "心理状态", meal: "饮食" };

export function sleepDuration(bedtime: string, wake: string) {
  const minutes = (time: string) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const total = (minutes(wake) - minutes(bedtime) + 1440) % 1440;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return {
    compact: hours + "h" + (rest ? String(rest).padStart(2, "0") : ""),
    label: [hours && hours + " 小时", rest && rest + " 分钟"]
      .filter(Boolean)
      .join(" "),
    overnight: bedtime > wake,
  };
}

export function weekOverview({ end, records }: HealthWeek) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(end, i - 6);
    const items = records.filter((item) => item.date === date);
    const sleep = items.find((item) => item.kind === "sleep");
    const mood = items.filter((item) => item.kind === "mood").at(-1);
    const meals = items.filter((item) => item.kind === "meal").length;
    return {
      date,
      items,
      sleep: sleep && sleepDuration(sleep.bedtime, sleep.time),
      mood: mood?.mood,
      meals,
    };
  });
}

export function recordSummary(item: HealthRecord) {
  const { time } = item;
  switch (item.kind) {
    case "sleep": {
      const duration = sleepDuration(item.bedtime, time);
      return {
        title: duration.label,
        detail:
          (duration.overnight ? "前一天 " : "") + item.bedtime + " – " + time,
        notes: [
          item.quality,
          item.awakenings !== null && "夜醒 " + item.awakenings + " 次",
          item.dream,
          item.energy,
        ],
      };
    }
    case "mood":
      return {
        title: item.mood,
        detail: [time, item.stress && "压力" + item.stress, ...item.factors]
          .filter(Boolean)
          .join(" · "),
        notes: [item.note],
      };
    case "meal":
      return {
        title: item.meal + " · " + time,
        detail: item.food,
        notes: [
          ...item.tags,
          item.fullness,
          item.waterMl !== null && "饮水 " + item.waterMl + " ml",
        ],
      };
  }
}
