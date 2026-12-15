import {
  dimensionFields,
  type DimensionDetails,
  type HealthField,
} from "../../shared/healthDimensions.ts";
import type { HealthRecord, HealthWeek } from "../../shared/health";
import { addDays } from "../../shared/planDates.mts";

export type HealthKind = HealthRecord["kind"];
export const healthLabels = {
  sleep: "睡眠",
  meal: "饮食",
  water: "饮水",
  exercise: "运动健康",
  body: "身体机能",
  mood: "情绪健康",
  stress: "压力管理",
  growth: "自我成长",
  relationship: "人际关系",
  connection: "社会连接",
  habit: "生活习惯",
  environment: "环境健康",
  prevention: "健康预防",
} satisfies Record<HealthKind, string>;

export const defaultDaily: HealthKind[] = [
  "sleep",
  "mood",
  "meal",
  "exercise",
  "body",
  "water",
];
export const healthGroups: Record<string, Exclude<HealthKind, "water">[]> = {
  身体健康: ["sleep", "meal", "exercise", "body"],
  心理健康: ["mood", "stress", "growth"],
  社会健康: ["relationship", "connection"],
  生活保障: ["habit", "environment", "prevention"],
};

export function recordsFor(items: HealthRecord[], kind: HealthKind) {
  return items.filter(
    (item) =>
      item.kind === kind ||
      (kind === "stress" && item.kind === "mood" && item.stress) ||
      (kind === "water" && item.kind === "meal" && item.waterMl != null),
  );
}

export function waterAmount(items: HealthRecord[]) {
  return recordsFor(items, "water").reduce(
    (sum, item) =>
      sum +
      (item.kind === "meal"
        ? (item.waterMl ?? 0)
        : item.kind === "water"
          ? Number(item.values.amount)
          : 0),
    0,
  );
}

function dimensionSummary(item: HealthRecord & DimensionDetails) {
  const { values, kind } = item;
  const fields: HealthField[] = dimensionFields[kind];
  const parts = fields
    .filter((field) => values[field.key] != null)
    .map(({ key, label, unit }) => {
      if (unit) return label + " " + values[key] + " " + unit;
      if (["lonely", "belonging", "satisfaction", "stress"].includes(key))
        return label + " " + values[key];
      return String(values[key]);
    });
  if (kind === "prevention") parts.splice(0, 2, parts.slice(0, 2).join(" · "));
  const [title, ...notes] = parts;
  return { title, detail: item.time, notes };
}

export function cardSummary(kind: HealthKind, item: HealthRecord) {
  if (kind === "water" && item.kind === "meal")
    return {
      title: item.waterMl + " ml",
      detail: item.time + " · " + item.meal + "随餐",
      notes: [],
    };
  if (kind === "stress" && item.kind === "mood")
    return {
      title: "压力" + item.stress,
      detail: item.time + " · 来自情绪记录",
      notes: [...item.factors, item.note],
    };
  return recordSummary(item);
}

export function dailyValue(items: HealthRecord[], kind: HealthKind) {
  const records = recordsFor(items, kind);
  const last = records.at(-1);
  if (!last) return "—";
  switch (kind) {
    case "sleep":
      return last.kind === "sleep"
        ? sleepDuration(last.bedtime, last.time).compact
        : "—";
    case "water":
      return String(waterAmount(items));
    case "exercise":
      return String(
        records.reduce(
          (sum, r) =>
            sum + (r.kind === "exercise" ? Number(r.values.minutes) : 0),
          0,
        ),
      );
    case "mood":
      return last.kind === "mood" ? last.mood : "—";
    case "stress":
      return last.kind === "mood"
        ? last.stress
        : last.kind === "stress"
          ? String(last.values.stress)
          : "—";
    default:
      return records.length + " 次";
  }
}

export function dailySummary(items: HealthRecord[], kind: HealthKind) {
  const value = dailyValue(items, kind);
  if (value === "—") return;
  if (kind === "sleep") return value.replace(/h(\d+)$/, "h $1m");
  if (kind === "water") return value + " ml";
  if (kind === "exercise") return value + " 分钟";
  return value;
}

export function sleepDuration(bedtime: string, wake: string) {
  const total = sleepMinutes(bedtime, wake);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return {
    compact: compactDuration(total),
    label: [hours && hours + " 小时", rest && rest + " 分钟"]
      .filter(Boolean)
      .join(" "),
    overnight: bedtime > wake,
  };
}

export function compactDuration(minutes: number) {
  const rest = minutes % 60;
  return (
    Math.floor(minutes / 60) + "h" + (rest ? String(rest).padStart(2, "0") : "")
  );
}

export function sleepMinutes(bedtime: string, wake: string) {
  const minutes = (time: string) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return (minutes(wake) - minutes(bedtime) + 1440) % 1440;
}

export function weekOverview({ end, records }: HealthWeek) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(end, i - 6);
    const items = records.filter((item) => item.date === date);
    return { date, items };
  });
}

export function recordSummary(item: HealthRecord) {
  if ("values" in item) return dimensionSummary(item);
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
