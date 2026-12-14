import type { HealthRecord } from "../../shared/health";
import { addDays } from "../../shared/planDates.mts";
import {
  healthLabels,
  compactDuration,
  dailyValue,
  recordsFor,
  sleepMinutes,
  waterAmount,
  type HealthKind,
} from "./health.ts";

export const periods = { week: "周报", month: "月报", year: "年报" };
export type Period = keyof typeof periods;

export function reportRange(date: string, today: string, period: Period) {
  if (period === "week") return { start: addDays(date, -6), end: date };
  const start =
    period === "year" ? date.slice(0, 4) + "-01-01" : date.slice(0, 7) + "-01";
  const last = new Date(start);
  last.setUTCMonth(last.getUTCMonth() + (period === "year" ? 12 : 1), 0);
  const end = last.toISOString().slice(0, 10);
  return { start, end: end > today ? today : end };
}

const details = {
  weight: ["body", "平均体重", "kg"],
  waist: ["body", "平均腰围", "cm"],
  pulse: ["body", "平均心率", "次/分"],
  systolic: ["body", "平均收缩压", "mmHg"],
  diastolic: ["body", "平均舒张压", "mmHg"],
  satisfaction: ["growth", "生活满意度", ""],
  lonely: ["connection", "孤独感", ""],
  belonging: ["connection", "归属感", ""],
} as const;
type FieldMetric = keyof typeof details;
export type Metric = HealthKind | FieldMetric;
function isField(metric: Metric): metric is FieldMetric {
  return Object.hasOwn(details, metric);
}
export function metricKind(metric: Metric) {
  return isField(metric) ? details[metric][0] : metric;
}

const labels: Partial<Record<HealthKind, string>> = {
  sleep: "平均睡眠",
  water: "日均饮水",
  exercise: "运动时长",
  mood: "常见心情",
  stress: "常见压力",
};
export function metricLabel(metric: Metric) {
  return isField(metric)
    ? details[metric][1]
    : (labels[metric] ?? healthLabels[metric] + "次数");
}
export const metrics = (
  [...Object.keys(healthLabels), ...Object.keys(details)] as Metric[]
).map((value) => ({ value, label: metricLabel(value) }));

export function metricRecords(records: HealthRecord[], metric: Metric) {
  const items = recordsFor(records, metricKind(metric));
  return isField(metric)
    ? items.filter((r) => "values" in r && r.values[metric] != null)
    : items;
}

function mostCommon(values: string[]) {
  const counts = new Map<string, number>();
  for (const label of values) counts.set(label, (counts.get(label) ?? 0) + 1);
  const max = Math.max(...counts.values());
  const top = [...counts.keys()].filter((key) => counts.get(key) === max);
  return top.length === 1 ? top[0] : "并列";
}

export function reportMetric(records: HealthRecord[], kind: Metric) {
  const items = metricRecords(records, kind);
  if (!items.length) return "—";
  if (isField(kind)) {
    const unit = details[kind][2];
    const values = items.flatMap((item) =>
      "values" in item ? [item.values[kind]] : [],
    );
    if (!unit) return mostCommon(values.map(String));
    const mean =
      values.map(Number).reduce((sum, n) => sum + n, 0) / values.length;
    return Number(mean.toFixed(1)) + " " + unit;
  }
  if (kind === "sleep") {
    const total = items.reduce(
      (sum, r) =>
        sum + (r.kind === "sleep" ? sleepMinutes(r.bedtime, r.time) : 0),
      0,
    );
    return compactDuration(Math.round(total / items.length));
  }
  if (kind === "water")
    return (
      Math.round(waterAmount(items) / new Set(items.map((r) => r.date)).size) +
      " ml"
    );
  if (kind === "exercise") return dailyValue(items, kind) + " 分";
  if (kind === "mood" || kind === "stress")
    return mostCommon(items.map((item) => dailyValue([item], kind)));
  return items.length + " 次";
}

export function reportRows(
  records: HealthRecord[],
  start: string,
  end: string,
  period: Period,
) {
  const rows = new Map<string, HealthRecord[]>();
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const key = period === "year" ? date.slice(0, 7) : date;
    if (!rows.has(key)) rows.set(key, []);
  }
  for (const record of records)
    rows
      .get(period === "year" ? record.date.slice(0, 7) : record.date)
      ?.push(record);
  return [...rows].map(([key, items]) => ({
    label:
      period === "year"
        ? Number(key.slice(5)) + " 月"
        : key.slice(5).replace("-", "/"),
    items,
  }));
}
