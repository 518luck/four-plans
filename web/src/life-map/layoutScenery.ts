import type { festivalDates } from "./festivals.ts";
import type { LifeMapPlace } from "../../../shared/contracts";
import { regionalStays } from "./regions.ts";
import type { Asset } from "./sky.ts";
import { quarterOf, quarterStart, clamp } from "./geometry.ts";
import { seasonal, roads, rocks, plants, type Piece } from "./scenery.ts";

export function season(day: number) {
  return quarterOf(day) % 4;
}

type Scene = {
  piece: Piece;
  day: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
};
export function layoutScenery(
  left: number,
  span: number,
  S: number,
  H: number,
  stops: readonly { d: number; y: number }[],
  disabled: ReadonlySet<Asset>,
  bounds: (x: number, radius: number) => number[],
  places: LifeMapPlace[] = [],
  dates: ReturnType<typeof festivalDates> = [],
) {
  const scenes: Scene[] = [];
  const enabled = (id: Piece) => !disabled.has(id);
  const trails = roads.filter(enabled),
    peaks = rocks.filter(enabled),
    accents = plants.filter(enabled);
  const pick = (ids: Piece[], seed: number) =>
    ids.length ? ids[Math.abs(seed) % ids.length] : undefined;
  const xAt = (d: number) => (d - left) * S;
  // Anchor the first vignette close to arrival, even on a one-day trip.
  const regional: (Scene & { trip: boolean })[] = [];
  const stepDays = Math.max(1, Math.round(220 / S));
  for (const { start, end, region, trip } of regionalStays(places)) {
    const ids = region.ids.filter(enabled);
    if (!ids.length || end < left - 100 / S || start > left + span + 100 / S)
      continue;
    const firstDay =
      start + Math.min(Math.floor((end - start - 1) / 2), Math.floor(55 / S));
    for (
      let i = Math.max(0, Math.ceil((left - 100 / S - firstDay) / stepDays));
      ;
      i++
    ) {
      const d = firstDay + i * stepDays;
      const x = xAt(d);
      if (d >= end || x > span * S + 100) break;
      const scale = Math.min(1.2, H / 350);
      const [high, low] = bounds(x, scale * 175);
      const y = Math.max(
        H * (0.77 + 0.04 * Math.sin(d)),
        low + scale * 57 + 10,
      );
      const base = y <= H - 16 ? y : high - 14;
      if (base < scale * 55 + 42) continue;
      regional.push({
        trip,
        piece: ids[i % ids.length],
        day: d,
        x,
        y: base,
        scale,
        opacity: 0.84,
      });
    }
  }
  // Reserved festival scenes take priority over automatic scenery at this date.
  const landmarks: Scene[] = [];
  for (const { day, festival } of dates) {
    const piece = festival.scene;
    if (!piece || !enabled(piece)) continue;
    const x = xAt(day);
    const scale = Math.min(1.45, H / 320);
    const [high, low] = bounds(x, scale * 175);
    const y =
      low + scale * 60 > H - 32
        ? high - 18
        : Math.max(H * 0.82, low + scale * 60);
    if (
      y < 55 * scale + 12 ||
      landmarks.some((item) => Math.abs(item.x - x) < 115 * scale)
    )
      continue;
    landmarks.push({ piece, day, x, y, scale, opacity: 1 });
  }
  // Give short trips the space occupied by a neighbouring long stay.
  for (const item of regional.sort((a, b) => Number(b.trip) - Number(a.trip))) {
    if (
      !landmarks.some((other) => Math.abs(other.x - item.x) < 120 * item.scale)
    )
      landmarks.push(item);
  }
  // Subdivide each season independently so annual views never skip a season.
  const first = quarterOf(left);
  for (let q = first - 1; q <= first + Math.ceil(span / 89) + 1; q++) {
    const from = quarterStart(q),
      length = quarterStart(q + 1) - from;
    const count = Math.max(1, Math.round((length * S) / 172));
    const step = length / count;
    const size = Math.min(1.6, H / 280, (step * S) / 116);
    const mountain = seasonal[q % 4];
    for (
      let j = Math.max(0, Math.floor((left - from) / step) - 1);
      j < count;
      j++
    ) {
      const i = q * 37 + j;
      const d = from + Math.floor((j + 0.45) * step);
      const x = xAt(d);
      if (x > span * S + 200) break;
      if (x < -250) continue;
      const scale = size * (0.84 + 0.14 * Math.sin(i * 7));
      const [high] = bounds(x, scale * 145);
      const y = Math.min(high - 3, H * (0.57 + 0.09 * Math.sin(i * 2.3)));
      const piece =
        enabled(mountain) && (j % 2 === 0 || !peaks.length)
          ? mountain
          : pick(peaks, Math.floor(i / 2));
      if (piece && y > 55 * scale + 40)
        scenes.push({ piece, day: d, x, y, scale, opacity: 0.68 });
      const detail = pick(accents, i * 7 + q);
      if (!detail) continue;
      const near = d + Math.round(step * 0.38);
      const u = xAt(near);
      const s = size * (0.46 + 0.13 * Math.cos(i * 11));
      const floor = bounds(u, s * 145)[1];
      const ground = floor
        ? floor + 60 * s + 6
        : H * (0.72 + 0.1 * Math.sin(i * 1.7));
      if (
        ground < H - 12 &&
        !landmarks.some((item) => Math.abs(item.x - u) < item.scale * 85)
      )
        scenes.push({
          piece: detail,
          day: near,
          x: u,
          y: ground,
          scale: s,
          opacity: 0.79,
        });
    }
  }
  // The painted approach ends at (60,55), the foot of the flag.
  if (trails.length) {
    let last = -Infinity;
    for (const { d, y } of stops) {
      const x = xAt(d),
        base = y * H;
      if (x < -110 || x > span * S + 110 || x - last < 92) continue;
      let scale = Math.min(
        1.58,
        clamp(Math.sqrt(S / 12), 0.8, 1.58),
        (base - 38) / 55,
      );
      // A steep neighbouring road leaves less room for the mountain crown.
      while (scale >= 0.55 && bounds(x, scale * 110)[0] < base - 27 * scale)
        scale *= 0.78;
      if (scale < 0.55) continue;
      scenes.push({
        piece: trails[Math.abs(d * 17 + season(d)) % trails.length],
        day: d,
        x,
        y: base,
        scale,
        opacity: 0.9,
      });
      last = x;
    }
  }
  return [...scenes, ...landmarks];
}
