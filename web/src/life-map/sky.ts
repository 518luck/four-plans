import { day, clamp } from "./geometry.ts";
import { type Piece, seasonal } from "./scenery.ts";

export const effects = {
  sunrise: "日出朝霞",
  sun: "暖阳",
  sunset: "日落晚霞",
  moon: "弦月",
  stars: "星河",
  meteor: "流星",
  clouds: "流云",
  birds: "归鸟",
  drizzle: "细雨",
  flurry: "飘雪",
  rainbow: "雨后虹",
  storm: "暴风雨",
  blizzard: "暴风雪",
  dust: "沙尘暴",
  petals: "飞花",
  butterfly: "彩蝶",
  firefly: "萤火",
  leaves: "落枫",
  lantern: "天灯",
};
export type Effect = keyof typeof effects;
export type Asset = Piece | Effect;
export const effectGroups: { title: string; ids: Effect[] }[] = [
  {
    title: "日月星辰",
    ids: ["sunrise", "sun", "sunset", "moon", "stars", "meteor"],
  },
  {
    title: "云雨晴雪",
    ids: ["clouds", "birds", "drizzle", "flurry", "rainbow"],
  },
  {
    title: "四季生灵",
    ids: ["petals", "butterfly", "firefly", "leaves", "lantern"],
  },
  { title: "极端天气", ids: ["storm", "blizzard", "dust"] },
];
const seasons: Partial<Record<Effect, number[]>> = {
  drizzle: [1, 2, 3],
  rainbow: [1, 2],
  flurry: [0],
  storm: [1, 2, 3],
  blizzard: [0],
  dust: [1, 3],
  petals: [1],
  butterfly: [1, 2],
  firefly: [2],
  leaves: [3],
  lantern: [0, 3],
};
export function inSeason(id: Asset, k: number) {
  if (id in effects) return seasons[id as Effect]?.includes(k) ?? true;
  const fixed = seasonal.indexOf(id as Piece);
  return fixed === -1 || fixed === k;
}

// Stylized Beijing-time daylight. Longer summer days, no location permission.
export function skyClock(now: number) {
  const local = now + 8 * 3600000;
  const date = new Date(local);
  const hour = (local % day) / 3600000;
  const elapsed = (local - Date.UTC(date.getUTCFullYear(), 0, 1)) / day;
  const shift = 1.35 * Math.sin(((elapsed - 80) * 2 * Math.PI) / 365.25);
  const rise = 6.25 - shift,
    set = 18.25 + shift;
  const night = hour < rise || hour >= set;
  const progress = night
    ? ((hour - set + 24) % 24) / (24 - set + rise)
    : (hour - rise) / (set - rise);
  const glow = clamp(
    1 - Math.min(Math.abs(hour - rise), Math.abs(hour - set)) / 0.9,
    0,
    1,
  );
  const twilight: Effect = hour < 12 ? "sunrise" : "sunset";
  return {
    night,
    progress,
    glow,
    twilight,
    slot: Math.floor(local / 10800000),
  };
}

export function weather(
  k: number,
  quarter: number,
  slot: number,
): Effect | undefined {
  // One weather pattern per season panel, refreshed every three hours.
  const roll =
    (Math.imul(slot ^ Math.imul(quarter, 7919), 2654435761) >>> 0) % 100;
  if (roll < 5)
    return k === 0 ? "blizzard" : k === 2 || roll >= 2 ? "storm" : "dust";
  if (roll < 35) return k === 0 ? "flurry" : "drizzle";
  if (roll < 43 && (k === 1 || k === 2)) return "rainbow";
}

export function activeEffects(
  k: number,
  quarter: number,
  clock: ReturnType<typeof skyClock>,
  disabled: ReadonlySet<Asset>,
) {
  const ids: Effect[] = [];
  const event = weather(k, quarter, clock.slot);
  const current = event && !disabled.has(event) ? event : undefined;
  const severe =
    current === "storm" || current === "blizzard" || current === "dust";
  if (!severe) ids.push("clouds");
  if (current && (current !== "rainbow" || !clock.night)) ids.push(current);
  if (!current || current === "rainbow") {
    if (clock.night) ids.push("stars", "meteor", "firefly", "lantern");
    else ids.push("birds", "butterfly");
    ids.push("petals", "leaves");
  }
  return ids.filter((id) => inSeason(id, k) && !disabled.has(id));
}
