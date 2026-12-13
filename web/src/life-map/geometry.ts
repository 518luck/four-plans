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
