import type { LifeMapFestival } from "../../../shared/contracts.ts";
import { dayNumber, isoDate } from "./geometry.ts";

function occursOn(item: LifeMapFestival, date: string) {
  return (
    item.date === date ||
    (item.yearly && date > item.date && date.slice(5) === item.date.slice(5))
  );
}

export function festivalsOn(festivals: LifeMapFestival[], date: string) {
  return festivals.filter((item) => occursOn(item, date));
}

// Expand only years crossed by the visible canvas. Skip Feb 29 in ordinary years.
export function festivalDates(
  festivals: LifeMapFestival[],
  start: number,
  end: number,
) {
  const result: { day: number; festival: LifeMapFestival }[] = [];
  if (!festivals.length) return result;
  const first = Number(isoDate(start).slice(0, 4));
  const last = Number(isoDate(end).slice(0, 4));
  for (let year = first; year <= last; year++) {
    const prefix = String(year).padStart(4, "0");
    for (const festival of festivals) {
      const date = prefix + festival.date.slice(4);
      if (!occursOn(festival, date)) continue;
      const day = dayNumber(date);
      if (day >= start && day <= end && isoDate(day) === date)
        result.push({ day, festival });
    }
  }
  return result.sort((a, b) => a.day - b.day);
}
