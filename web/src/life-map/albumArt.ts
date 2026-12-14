import { paintEffect } from "./paintSky.ts";
import type { Effect, Asset } from "./sky.ts";

// Sky, mist and ink. Keep the horizon light enough to separate the ridges.
const palettes: Partial<Record<Effect, [string, string, string]>> = {
  sunrise: ["#f3c18c", "#fff2d5", "#5d5147"],
  sun: ["#acd0d0", "#fff7df", "#214c4c"],
  sunset: ["#db8e7c", "#ffdfbb", "#533b4e"],
  moon: ["#142c46", "#8ca5ad", "#0d2337"],
  stars: ["#0c1f3b", "#647f96", "#091e32"],
  meteor: ["#192339", "#978ca0", "#16182d"],
  storm: ["#243549", "#8d9ba5", "#122234"],
  lantern: ["#282637", "#b28670", "#251f2d"],
  firefly: ["#132d36", "#587f7d", "#0a2225"],
  drizzle: ["#8da6af", "#e2ece5", "#244556"],
  flurry: ["#93afc7", "#f4f7fb", "#435d77"],
  blizzard: ["#7896ad", "#dceaf1", "#2c475e"],
  dust: ["#c89d68", "#f5dbac", "#665139"],
  leaves: ["#ebcb9a", "#fff2d5", "#80472f"],
  petals: ["#ecceca", "#fff8ee", "#754956"],
  butterfly: ["#bad1bd", "#fff9da", "#275741"],
};

// Shared SVG/Canvas contours, seeded by the asset so returning to a tab keeps the same view.
export function albumRidges(id: Asset, count: number) {
  let seed = 0;
  for (const char of id) seed = seed * 31 + char.charCodeAt(0);
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const valley = 80 + random() * 40;
  return Array.from({ length: count }, (_, i) => {
    const center = valley + (i % 2 ? 1 : -1) * (12 + random() * 24);
    // Uneven peaks, then progressively finer broken edges.
    let heights = Array.from(
      { length: 9 },
      (_, n) =>
        73 +
        11 * i -
        Math.min(1, Math.abs(n * 25 - center) / 100) * (10 + random() * 36) -
        random() * 10,
    );
    for (let span = 25; span > 0.5; span /= 2) {
      const next = [heights[0]];
      for (let k = 1; k < heights.length; k++) {
        const midpoint = (heights[k - 1] + heights[k]) / 2;
        next.push(midpoint + (random() - 0.5) * span * 0.8, heights[k]);
      }
      heights = next;
    }
    const points = heights.map(
      (y, k) =>
        ((k * 200) / (heights.length - 1)).toFixed(1) + " " + y.toFixed(1),
    );
    return {
      d: "M0 110L" + points.join(" ") + "L200 110Z",
      top: Math.min(...heights),
    };
  });
}

// Reuse the parsed contours across scrolling, filtering and reopening the album.
const contours = new Map<Effect, { path: Path2D; top: number }[]>();

export function createAlbumPreview(c: CanvasRenderingContext2D, id: Effect) {
  const lightInk = [
    "flurry",
    "blizzard",
    "moon",
    "stars",
    "meteor",
    "storm",
    "lantern",
    "firefly",
  ].includes(id);
  const behind = [
    "sunrise",
    "sun",
    "sunset",
    "moon",
    "stars",
    "meteor",
    "rainbow",
  ].includes(id);
  const [skyColor, mist, ink] = palettes[id] ?? [
    "#aecacd",
    "#f7f4e8",
    "#2c5054",
  ];
  const sky = c.createLinearGradient(0, 0, 0, 110);
  sky.addColorStop(0, skyColor);
  sky.addColorStop(0.76, mist);
  sky.addColorStop(1, mist);
  let paths = contours.get(id);
  if (!paths) {
    paths = albumRidges(id, 5).map(({ d, top }) => ({
      path: new Path2D(d),
      top,
    }));
    contours.set(id, paths);
  }
  const ridges = paths.map(({ path, top }, i) => {
    const wash = c.createLinearGradient(0, top, 0, 86 + i * 10);
    wash.addColorStop(0, ink);
    wash.addColorStop(1, ink + "00");
    return { path, wash };
  });
  return (time: number) => {
    c.fillStyle = sky;
    c.fillRect(0, 0, 200, 110);
    if (behind) {
      paintEffect(c, id, 200, 110, time, lightInk, true);
      // The washes are translucent, but the sun must stay behind every peak.
      c.fillStyle = sky;
      for (const { path } of ridges) c.fill(path);
    }
    c.save();
    for (const [i, { path, wash }] of ridges.entries()) {
      c.globalAlpha = 0.26 + i * 0.18;
      c.fillStyle = wash;
      c.fill(path);
    }
    c.restore();
    if (!behind) paintEffect(c, id, 200, 110, time, lightInk, true);
  };
}
