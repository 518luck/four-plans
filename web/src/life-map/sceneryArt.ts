import { pieces, type Piece, type Stamp } from "./scenery.ts";

export const seasons = [
  { value: -1, label: "跟随日期" },
  { value: 1, label: "春" },
  { value: 2, label: "夏" },
  { value: 3, label: "秋" },
  { value: 0, label: "冬" },
];
const fixed: Partial<Record<Piece, number>> = {
  blossom: 1,
  green: 2,
  maple: 3,
  snow: 0,
};
export function defaultSeason(id: Piece) {
  return fixed[id] ?? -1;
}

// Seasonal scenes share a slot at a flag. Smaller accents remain independent.
export function placeStamp(stamps: Stamp[], next: Stamp) {
  if (!("flag" in next)) return [...stamps, next];
  const index = stamps.findIndex(
    (s) =>
      "flag" in s &&
      s.flag === next.flag &&
      (s.piece === next.piece || (s.piece in fixed && next.piece in fixed)),
  );
  if (index < 0) return [...stamps, next];
  return stamps.map((s, i) => (i === index ? next : s));
}

type Layer = {
  d: string;
  fill: string;
  opacity: number;
  transform?: [number, number, number];
};
const palette = [
  ["#718da6", "#374f63", "#dcebf0", "#abc8d9"],
  ["#8aa78c", "#486858", "#e59b9d", "#f3c8ba"],
  ["#53918b", "#295c53", "#59875a", "#a4b563"],
  ["#b68a61", "#6d5943", "#bf562f", "#e9ad49"],
];
const road =
  "M58 56C43 51 27 50 33 45S84 41 76 35S39 32 45 27Q48 24 62 22Q50 25 47 27C44 30 77 29 80 35S38 43 38 46Q38 48 65 55Z";
const switchback =
  "M57 56Q42 54 25 48C9 42 12 36 35 33L49 30Q43 33 32 35C14 39 13 43 32 46L66 55Z";
const trunk = "M-1 0L0 -6 -4 -11 0 -8 1 -14 2 -9 5 -12 2 -6 1 0Z";
const crown =
  "M-6 -8Q-11 -11 -6 -14Q-6 -20 -1 -18Q3 -23 6 -16Q12 -14 7 -10Q8 -6 3 -7L0 -8Z";
const fir =
  "M-1 0L-1 -6 -8 -5 -4 -9 -6 -9 -2 -13 -4 -13 0 -22 4 -13 2 -13 7 -9 4 -9 9 -5 1 -6 1 0Z";
const tuft = "M0 0Q0 -4 -4 -7Q0 -5 1 -2L2 -10 2 -2Q4 -6 7 -6L3 0Z";
const water =
  "M0 58Q30 54 56 56T120 55L92 59 73 58 56 61 18 60ZM28 63L55 61 86 63Z";
const stream =
  "M68 22Q79 25 74 32L73 42Q72 49 89 54L62 54Q76 50 71 39L72 30Q74 24 68 22Z";

// Shared vector layers keep the library, map and seasonal variants aligned.
export function artwork(id: Piece, season: number, dark: boolean) {
  const [rock, bark, leaf, light] = palette[season];
  const ink = dark ? "#b4c8be" : bark;
  const layers: Layer[] = [];
  function add(
    d: string,
    fill: string,
    opacity = 1,
    transform?: Layer["transform"],
  ) {
    layers.push({ d, fill, opacity, transform });
  }
  pieces[id].layers.forEach((path, i) => {
    const solid =
      id === "mist" || (i === 2 && (id === "forest" || id === "pagoda"));
    add(path, solid ? ink : "wash", id === "mist" ? 0.45 : 0.48 + i * 0.2);
  });
  const trees = (locations: number[][], evergreen = false) =>
    locations.forEach(([x, y, s], i) => {
      const at: [number, number, number] = [x, y, s];
      if (evergreen) {
        add(fir, bark, 0.95, at);
        if (season === 0)
          add(
            "M-4 -13L0 -22 4 -13 0 -15ZM-7 -8L-2 -13 2 -13 6 -9 0 -11Z",
            leaf,
            0.96,
            at,
          );
      } else {
        add(trunk, bark, 1, at);
        add(crown, i % 3 === 1 ? light : leaf, 0.93, at);
        add("M-7 -12Q-6 -19 -1 -18Q2 -21 5 -15L0 -16Z", light, 0.72, at);
      }
    });
  if (id === "snow" || id === "green" || id === "winding" || id === "grove") {
    add(
      "M14 49L26 27 31 30 37 20 42 22 51 12 57 16 62 10 69 20 75 19 82 32 70 26 67 30 61 19 58 23 52 18 42 30 43 26 33 38 27 33Z",
      season === 0 ? "#f2f7fc" : light,
      0.83,
    );
    add(
      "M33 39L50 17 44 31 41 30ZM64 21L76 37 70 34ZM86 35L99 48 92 45Z",
      bark,
      0.36,
    );
  }
  if (id === "green" || id === "bridge") {
    add(water, "#72a6ad", 0.72);
    add(stream, "#c1e4ea", 0.95);
  }
  if (id === "bridge") {
    add("M20 55Q60 22 100 55H85Q60 31 35 55Z", bark);
    add("M19 55Q60 19 101 55L97 55Q60 25 23 55Z", "#ddbd91");
  }
  if (id === "winding" || id === "grove" || id === "bend" || id === "pass") {
    add(
      id === "winding"
        ? road
        : id === "pass"
          ? "M56 56C32 46 76 46 60 36C83 47 42 46 65 56Z"
          : switchback,
      "#dabb8a",
    );
  }
  if (
    id === "grove" ||
    id === "snow" ||
    id === "winding" ||
    id === "pass" ||
    id === "bridge"
  )
    trees(
      [
        [12, 50, 0.7],
        [21, 48, 0.92],
        [26, 46, 0.56],
        [86, 41, 0.6],
        [95, 48, 1],
        [105, 49, 0.63],
      ],
      true,
    );
  if (
    id === "blossom" ||
    id === "maple" ||
    id === "green" ||
    id === "bend" ||
    id === "thicket"
  )
    trees([
      [15, 51, 0.58],
      [25, 48, 0.85],
      [34, 50, 0.7],
      [80, 46, 0.58],
      [90, 45, 0.86],
      [101, 49, 0.62],
      [109, 52, 0.48],
    ]);
  if (
    id === "grass" ||
    id === "grove" ||
    id === "thicket" ||
    id === "reeds" ||
    id === "blossom"
  ) {
    if (id === "reeds") add(water, "#739caa", 0.78);
    for (let i = 0; i < 17; i++) {
      const x = 9 + 6 * i,
        y = 50 + Math.sin(i * 4) * 4;
      const s = (0.46 + (i % 4) * 0.15) * (id === "reeds" ? 2.8 : 1);
      add(tuft, i % 2 ? light : bark, 0.85, [x, y, s]);
      if (id === "reeds")
        add("M2 -8Q-2 -11 1 -13Q3 -11 2 -8Z", light, 0.96, [x, y, s]);
    }
  }
  return { rock, layers };
}
