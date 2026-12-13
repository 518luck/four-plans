import type { LifeMapFlag } from "../../../shared/contracts";
import { dayNumber } from "./geometry.ts";

// Each layer is a small ink silhouette in a 120 × 64 frame.
// The opening at (60, 55) keeps the flag and the approach visible.
const pine =
  "M20 56Q26 44 23 37L19 29 24 16 23 28 27 31 34 22 28 34Q31 44 24 56ZM5 29Q6 24 11 24Q12 19 17 21Q22 18 25 25L18 28ZM16 17Q16 12 22 12Q24 5 31 9Q38 7 41 15L31 14 25 17ZM28 25Q30 20 38 21Q42 16 48 22L52 24 44 26 39 25ZM11 39Q14 33 19 35Q22 31 27 36L23 38ZM27 34Q32 28 37 30L43 34 33 35Z";
const ridge =
  "M0 63L12 43 21 24 26 29 36 17 41 18 50 6 56 16 60 14 67 24 75 18 84 29 90 22 93 26 98 25 110 46 120 63Z";
const rolling =
  "M0 63Q15 48 21 38L27 36Q39 21 52 29L58 28Q67 36 79 37L87 34Q99 35 120 63Z";
const cliffs =
  "M0 64L14 49 26 27 31 30 37 20 42 22 51 12 57 16 62 10 69 20 75 19 82 32 87 31 98 47 120 64Z";
const gate =
  "M0 64L7 38 12 21 15 23 24 7 29 10 33 18 37 17 42 33 53 48 62 50 75 31 78 23 82 25 95 9 98 13 103 11 113 36 120 64Z";
const meadow = "M0 64Q17 42 40 46T80 45Q103 38 120 64Z";
const snowbank = "M0 64L21 48 39 41 53 45 76 36 96 45 120 64Z";
export const pieces = {
  blossom: { label: "春山花雨", layers: [ridge, rolling, meadow] },
  green: { label: "夏岭听泉", layers: [ridge, cliffs, meadow] },
  maple: { label: "秋林晚照", layers: [rolling, ridge, meadow] },
  snow: { label: "冬山积雪", layers: [ridge, cliffs, snowbank] },
  winding: { label: "盘山小径", layers: [ridge, cliffs, rolling] },
  bend: { label: "绕山古道", layers: [cliffs, rolling, meadow] },
  pass: { label: "双峰山口", layers: [ridge, gate, meadow] },
  bridge: { label: "溪谷石桥", layers: [gate, rolling, meadow] },
  grove: { label: "山腰松径", layers: [cliffs, rolling, meadow] },
  grass: { label: "芳草坡", layers: [rolling, meadow] },
  thicket: { label: "杂木林", layers: [meadow] },
  reeds: { label: "芦苇滩", layers: [] },

  ring: {
    label: "环山",
    layers: [
      "M0 57L5 33 10 30 19 8 24 13 26 9 33 25 37 24 49 45 57 56 66 53 77 34 82 32 94 5 100 13 105 12 112 31 120 49V61H0Z",
      "M0 61L11 43 16 44 25 26 31 32 34 31 39 45 54 60ZM67 60L76 49 85 42 90 28 96 36 103 24 120 55V61Z",
      "M0 61L9 50 17 48 22 41 28 48 31 46 45 61ZM78 61L95 48 101 37 108 43 112 42 120 61Z",
    ],
  },
  peak: {
    label: "孤峰",
    layers: [
      "M7 60L30 48 44 30 49 31 55 13 58 16 64 2 70 8 74 24 79 22 86 39 112 60Z",
      "M24 60L49 39 57 34 66 9 65 26 72 30 73 39 96 60Z",
      "M19 60L33 55 41 45 45 47 55 32 58 39 52 52 72 60Z",
    ],
  },
  ridge: {
    label: "叠岭",
    layers: [
      "M0 56L9 42 17 39 26 20 33 28 38 26 47 37 57 29 66 12 74 17 76 14 86 32 98 24 120 54V60H0Z",
      "M0 60L24 45 30 47 48 31 52 36 57 34 70 47 81 44 97 30 120 59Z",
      "M0 60L10 52 20 53 36 42 48 48 57 47 73 56 93 45 120 60Z",
    ],
  },
  forest: {
    label: "松林",
    layers: [
      "M0 60Q30 42 62 53T120 57V61H0Z",
      "M59 56L64 35 60 23 65 13 63 23 67 31 74 26 67 35 62 56ZM51 26Q52 20 59 21Q61 18 64 24L58 27ZM55 15Q57 9 63 10Q70 3 76 11L81 14 72 13 68 16ZM65 26Q70 20 76 22Q81 19 86 26L74 28ZM47 36Q52 30 57 32Q61 27 66 34L55 37ZM88 57L94 41 92 27 96 36 102 33 96 42 91 57ZM82 31Q86 25 92 26Q95 20 102 26L107 30 93 29ZM90 40Q96 34 103 35Q110 31 115 39L102 41ZM77 44Q81 37 89 40L94 43Z",
      pine,
    ],
  },
  pagoda: {
    label: "古塔",
    layers: [
      "M5 59L27 48 38 46 48 40 74 41 83 49 93 50 115 60Z",
      "M0 61L20 50 32 52 44 45 56 51 81 47 92 55 120 61Z",
      "M49 46V35L40 32Q53 32 54 26L43 23Q54 23 55 17L46 14Q58 13 60 1Q62 13 74 14L65 17Q66 23 77 23L66 26Q67 32 80 32L71 35V46H63V40Q60 35 57 40V46Z",
    ],
  },
  mist: {
    label: "云岚",
    layers: [
      "M0 41Q26 37 43 29T86 26L60 30Q48 37 0 41Z",
      "M28 44Q46 43 64 35T120 34Q86 33 73 38T28 44Z",
      "M6 51Q34 44 94 46Q68 49 6 51Z",
    ],
  },
};
export type Piece = keyof typeof pieces;
export type Tool = Piece | "erase" | null;
export type Stamp = { piece: Piece; size: number; season?: number } & (
  { flag: number } | { day: number; y: number }
);
export const choices = Object.keys(pieces) as Piece[];

export function layoutStamps(
  stamps: Stamp[],
  flags: LifeMapFlag[],
  left: number,
  S: number,
  H: number,
) {
  if (!stamps.length) return [];
  const anchors = new Map(flags.map((f) => [f.id, f]));
  return stamps.flatMap((stamp, index) => {
    const anchor = "flag" in stamp ? anchors.get(stamp.flag) : stamp;
    if (!anchor) return [];
    const day = "targetOn" in anchor ? dayNumber(anchor.targetOn) : anchor.day;
    const scale =
      stamp.size *
      Math.min(1, H / 380) *
      Math.min(1, Math.max(0.42, Math.sqrt(S / 24)));
    return [
      { ...stamp, index, x: (day - left) * S, y: anchor.y * H, scale, day },
    ];
  });
}
