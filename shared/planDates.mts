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
