import type { LifeMapFlag, MapPoint } from "../../../shared/contracts";

export const day = 86400000;
export const dayNumber = (date: string) => Date.parse(date) / day;
export const isoDate = (n: number) =>
  new Date(Math.round(n) * day).toISOString().slice(0, 10);
export const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));
export const spans = [30, 90, 180, 365];

export function mapPoint(
  left: number,
  span: number,
  x: number,
  y: number,
): MapPoint {
  return { targetOn: isoDate(left + span * x), y: clamp(y, 0.21, 0.86) };
}

export function flagsByDay(flags: LifeMapFlag[]) {
  const days = new Map<string, LifeMapFlag[]>();
  for (const flag of flags) {
    const group = days.get(flag.targetOn);
    if (group) group.push(flag);
    else days.set(flag.targetOn, [flag]);
  }
  return days;
}

export function byDate(a: LifeMapFlag, b: LifeMapFlag) {
  return a.targetOn.localeCompare(b.targetOn) || a.id - b.id;
}

export function zoomAt(
  left: number,
  span: number,
  direction: number,
  ratio: number,
) {
  const next =
    spans[clamp(spans.indexOf(span) + direction, 0, spans.length - 1)];
  return { left: left + (span - next) * ratio, span: next };
}

// The road may cross the entire window with both endpoints outside it.
export function visibleStops(flags: LifeMapFlag[], left: number, span: number) {
  function lowerBound(day: number) {
    let lo = 0,
      hi = flags.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (dayNumber(flags[mid].targetOn) < day) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  return flags
    .slice(
      Math.max(0, lowerBound(left) - 1),
      lowerBound(Math.floor(left + span) + 1) + 1,
    )
    .map((f) => ({ ...f, d: dayNumber(f.targetOn) }));
}

// The winter quarter starts in December of the preceding calendar year.
export function quarterOf(d: number) {
  const start = new Date(d * day);
  return start.getUTCFullYear() * 4 + Math.floor((start.getUTCMonth() + 1) / 3);
}
export const quarterStart = (q: number) =>
  Date.UTC(Math.floor(q / 4), (q % 4) * 3 - 1, 1) / day;

// Two screens of pixels. Keep a reverse margin larger than the refill
// threshold so a small change of direction cannot trigger another paint.
export function bufferLeft(scroll: number, width: number, left?: number) {
  if (left === undefined) return Math.round(scroll - width / 2);
  const gap = scroll - left;
  if (gap < width * 0.1) return Math.round(scroll - width * 0.8);
  if (gap > width * 0.9) return Math.round(scroll - width * 0.2);
  return left;
}
