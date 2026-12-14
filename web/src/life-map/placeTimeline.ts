import type { LifeMapPlace } from "../../../shared/contracts";
import { dayNumber } from "./geometry.ts";

// A date occupies one day, centered on its tick. Keep short trips clickable.
export function placeTimeline(
  places: LifeMapPlace[],
  left: number,
  span: number,
  width: number,
) {
  const scale = width / span;
  const labelWidth = 136;
  const rows: number[] = [];
  return [...places].reverse().flatMap((place) => {
    const start = (dayNumber(place.startOn) - left - 0.5) * scale;
    const end = place.endOn
      ? (dayNumber(place.endOn) - left + 0.5) * scale
      : width;
    if (end <= 0 || start >= width || !width) return [];
    const x = Math.min(Math.max(0, start), Math.max(0, width - labelWidth));
    const right = Math.min(width, Math.max(end, x + labelWidth));
    let row = rows.findIndex((last) => last + 4 <= x);
    if (row < 0) row = rows.length;
    rows[row] = right;
    return [
      {
        place,
        x,
        width: right - x,
        row,
        from: Math.max(0, start) - x,
        to: Math.min(width, end) - x,
      },
    ];
  });
}
