import type { skyClock } from "../skyClock.ts";
import type { Piece } from "./scenery.ts";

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
export function inSeason(id: Effect, k: number) {
  return seasons[id]?.includes(k) ?? true;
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
