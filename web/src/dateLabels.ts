export function dateLabel(date: string, weekday = false): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    ...(weekday ? { weekday: "long" as const } : {}),
  }).format(new Date(`${date}T12:00:00Z`));
}

const timeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function timeLabel(iso?: string): string {
  if (!iso) return "";
  const timestamp = Date.parse(iso);
  return Number.isFinite(timestamp) ? timeFormatter.format(timestamp) : "";
}
