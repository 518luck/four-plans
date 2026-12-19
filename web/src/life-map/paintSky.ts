import type { LifeMapFestival } from "../../../shared/contracts.ts";
import { festivalDates } from "./festivals.ts";
import { skyClock } from "../skyClock.ts";
import { type Effect, type Asset, activeEffects } from "./sky.ts";
import { quarterOf, quarterStart } from "./geometry.ts";
type Pen = CanvasRenderingContext2D;
const tau = 2 * Math.PI;
const wrap = (v: number) => v - Math.floor(v);
const noise = (i: number) => wrap(Math.sin(i * 782.23 + 31.68) * 43758.54);

function haze(c: Pen, w: number, h: number, color: string, amount: number) {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, color);
  g.addColorStop(1, color + "00");
  c.globalAlpha = amount;
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}
function glow(
  c: Pen,
  x: number,
  y: number,
  r: number,
  color: string,
  opacity: number,
) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color + "00");
  c.globalAlpha = opacity;
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function orb(
  c: Pen,
  x: number,
  y: number,
  r: number,
  moon: boolean,
  color: string,
) {
  glow(c, x, y, r * 3.8, color, 0.24);
  c.globalAlpha = 0.94;
  c.fillStyle = color;
  c.beginPath();
  if (moon) {
    c.arc(x, y, r, -1.7, 0.32, true);
    c.bezierCurveTo(
      x - 0.1 * r,
      y + 0.66 * r,
      x - 0.7 * r,
      y - 0.38 * r,
      x + r * Math.cos(-1.7),
      y + r * Math.sin(-1.7),
    );
  } else c.arc(x, y, r, 0, tau);
  c.fill();
}

function sky(
  c: Pen,
  w: number,
  h: number,
  clock: ReturnType<typeof skyClock>,
  disabled: ReadonlySet<Asset>,
  dark: boolean,
) {
  const { night, progress, glow: light, twilight } = clock;
  const warmth = disabled.has(twilight) ? 0 : light;
  if (night)
    haze(c, w, h, "#243960", (dark ? 0.48 : 0.24) * (1 - warmth * 0.65));
  const x = w * (0.17 + 0.66 * progress),
    y = h * (0.39 - 0.22 * Math.sin(progress * Math.PI));
  const color = twilight === "sunrise" ? "#ffaf71" : "#ee775b";
  if (warmth) {
    glow(
      c,
      twilight === "sunrise" ? 0.17 * w : 0.83 * w,
      0.33 * h,
      h * 0.65,
      color,
      0.46 * warmth,
    );
    haze(c, w, h * 0.6, color, 0.15 * warmth);
  }
  if (!disabled.has(night ? "moon" : "sun"))
    orb(
      c,
      x,
      y,
      Math.max(10, Math.min(17, h * 0.036)),
      night,
      night ? (dark ? "#fff2cf" : "#566888") : warmth ? color : "#db7555",
    );
}

// Each effect draws in a bounded region. The gallery uses the same brushes.
export function paintEffect(
  c: Pen,
  id: Effect,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  mini = false,
  seed = 0,
) {
  const ink = dark ? "#cee2e6" : "#425573";
  const s = mini ? 0.78 : 1;
  c.save();
  c.lineCap = "round";
  if (id === "sunrise" || id === "sunset" || id === "moon" || id === "sun") {
    const color =
      id === "moon" ? "#ffefc4" : id === "sunrise" ? "#f9ae65" : "#e5714f";
    if (id !== "moon") glow(c, w * 0.5, h * 0.57, h * 0.77, color, 0.46);
    orb(
      c,
      w * 0.5,
      h *
        (id === "sun" || id === "moon"
          ? 0.36
          : 0.53 + (id === "sunrise" ? -1 : 1) * Math.sin(t * 0.45) * 0.14),
      h * 0.125,
      id === "moon",
      color,
    );
  } else if (id === "clouds") {
    const count = mini ? 2 : Math.max(2, Math.round(w / 250));
    for (let i = 0; i < count; i++) {
      const x =
        wrap((i + 0.31) / count + t * (mini ? 0.03 : 0.008) + 0.14) *
          (w + 160 * s) -
        80 * s;
      const y =
        h * ((mini ? 0.32 : 0.16) + noise(i + 17) * (mini ? 0.25 : 0.16));
      c.save();
      c.translate(x, y);
      c.scale(s * (0.84 + 0.52 * noise(i + 13)), s);
      c.fillStyle = ink;
      c.globalAlpha = mini ? 0.5 : 0.2;
      c.beginPath();
      c.moveTo(-72, 1);
      c.bezierCurveTo(-50, 0, -47, -6, -31, -4);
      c.bezierCurveTo(-22, -11, -12, -3, -4, -9);
      c.bezierCurveTo(10, -19, 21, -6, 29, -6);
      c.bezierCurveTo(44, -8, 46, 0, 72, 0);
      c.quadraticCurveTo(30, 4, -72, 1);
      c.fill();
      c.globalAlpha *= 0.68;
      c.beginPath();
      c.moveTo(-50, 5);
      c.quadraticCurveTo(-7, 1, 32, 5);
      c.quadraticCurveTo(5, 8, -50, 5);
      c.fill();
      c.restore();
    }
  } else if (id === "birds") {
    const x = wrap(0.38 + t * 0.035 + seed * 0.15) * (w + 100) - 50;
    for (let j = 0; j < 5; j++) {
      const u = x + (j - 2) * 17 * s,
        v =
          h * (mini ? 0.28 : 0.19) +
          Math.abs(j - 2) * 7 +
          Math.sin(t * 0.9 + j) * 3;
      const flap = (3 + Math.sin(t * 5 + j * 0.7) * 4) * s;
      c.strokeStyle = ink;
      c.globalAlpha = 0.82;
      c.lineWidth = 1.5 * s;
      c.beginPath();
      c.moveTo(u - 6 * s, v - flap);
      c.quadraticCurveTo(u - 3 * s, v - 3, u, v);
      c.quadraticCurveTo(u + 3 * s, v - 3, u + 6 * s, v - flap);
      c.stroke();
    }
  } else if (id === "rainbow") {
    for (let i = 0; i < 5; i++) {
      c.strokeStyle = ["#db7866", "#eaae59", "#9bbb8e", "#78abba", "#8285b9"][
        i
      ];
      c.lineWidth = 3 * s;
      c.globalAlpha = 0.44;
      c.beginPath();
      c.arc(
        w * 0.51,
        h * 0.65,
        Math.max(1, Math.min(w * 0.42, h * 0.42) - i * 2.7 * s),
        Math.PI * 1.07,
        Math.PI * 1.93,
      );
      c.stroke();
    }
  } else if (id === "meteor") {
    const p = mini
      ? wrap(t * 0.32 + 0.5)
      : wrap(t * 0.072 + 0.37 + seed * 0.171) * 6;
    if (p < 1) {
      const x = w * (0.92 - p * 0.76),
        y = h * (0.08 + p * 0.41);
      const g = c.createLinearGradient(x, y, x + 64 * s, y - 28 * s);
      g.addColorStop(0, ink);
      g.addColorStop(1, ink + "00");
      c.strokeStyle = g;
      c.lineWidth = 2 * s;
      c.globalAlpha = Math.sin(p * Math.PI);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 64 * s, y - 28 * s);
      c.stroke();
      glow(c, x, y, 6, ink, 0.9);
    }
  } else {
    const gale = id === "storm" || id === "blizzard" || id === "dust";
    const rain = id === "drizzle" || id === "storm";
    const snow = id === "flurry" || id === "blizzard";
    if (gale)
      glow(
        c,
        w / 2,
        h * 0.34,
        w / 2,
        id === "dust" ? "#c59857" : id === "storm" ? "#43516a" : "#9ebacc",
        0.34,
      );
    if (id === "storm") {
      // A single thin fork, with no full-screen flash.
      c.globalAlpha = Math.max(0, Math.cos(t * 1.6)) ** 8;
      c.strokeStyle = dark ? "#fcebc1" : "#7772aa";
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(w * 0.58, 0);
      c.lineTo(w * 0.43, h * 0.21);
      c.lineTo(w * 0.52, h * 0.19);
      c.lineTo(w * 0.38, h * 0.44);
      c.stroke();
    }
    const n = gale
      ? 88
      : rain || snow
        ? 42
        : id === "stars"
          ? 28
          : id === "firefly"
            ? 14
            : id === "butterfly" || id === "lantern"
              ? 3
              : 9;
    for (let i = 0; i < n; i++) {
      const a = noise(i + seed),
        b = noise(i + seed + 330),
        z = noise(i + seed + 707);
      const phase = t * (0.65 + z * 0.6),
        wave = Math.sin(phase + i);
      const dx = gale ? 0.52 : rain ? 0.08 : 0.033;
      const x = w * wrap(a + phase * dx + 0.016 * wave),
        y =
          h *
          wrap(
            b +
              phase *
                (rain ? 1.05 : snow ? 0.115 : id === "dust" ? 0.02 : 0.055),
          );
      const r = (0.65 + z * 1.6) * s;
      c.globalAlpha = 0.35 + z * 0.5;
      c.fillStyle = c.strokeStyle = ink;
      if (rain || id === "dust") {
        c.lineWidth = r * 0.58;
        if (!rain) c.strokeStyle = "#bb8a49";
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + (gale ? 10 : 2) * r, y + (rain ? 10 : 0.8) * r);
        c.stroke();
      } else if (snow || id === "stars" || id === "firefly") {
        const star = id === "stars",
          fly = id === "firefly";
        const u = star ? w * a : fly ? w * (a + 0.024 * wave) : x,
          v = star
            ? h * b * 0.4
            : fly
              ? h * (0.54 + b * 0.36 + 0.044 * Math.cos(phase))
              : y;
        const col = fly
          ? dark
            ? "#e6ef89"
            : "#999a26"
          : snow
            ? dark
              ? "#f6fbff"
              : "#9bbad0"
            : ink;
        if (fly || (star && z > 0.83))
          glow(c, u, v, fly ? 9 : 5, col, 0.32 + 0.21 * wave);
        c.globalAlpha = star || fly ? 0.6 + 0.36 * wave : 0.74;
        c.fillStyle = col;
        c.beginPath();
        c.arc(u, v, star ? r * 0.6 : r, 0, tau);
        c.fill();
      } else if (id === "lantern") {
        const v = h * wrap(b - phase * 0.035);
        glow(c, x, v, 14 * r, "#feab4c", 0.3);
        c.globalAlpha = 0.86;
        c.fillStyle = "#db7848";
        c.fillRect(x - 3 * r, v - 5 * r, 6 * r, 8 * r);
        c.fillStyle = "#ffe8a5";
        c.fillRect(x - r, v, r * 2, r * 2);
      } else if (id === "butterfly") {
        const v = h * (0.45 + b * 0.35 + 0.06 * wave);
        c.fillStyle = i % 2 ? "#edac49" : "#6ca7c0";
        for (const side of [-1, 1]) {
          c.beginPath();
          c.ellipse(
            x + side * 3 * s,
            v,
            (2 + Math.sin(phase * 7)) * s,
            5 * s,
            side * 0.65,
            0,
            tau,
          );
          c.fill();
        }
      } else {
        c.fillStyle =
          id === "petals" ? "#eb91a3" : i % 2 ? "#c46e37" : "#d5943b";
        c.beginPath();
        c.ellipse(x, y, r * 2.6, r * 1.25, phase + i, 0, tau);
        c.fill();
      }
    }
  }
  c.restore();
}

// Only the visible seasons and clock determine which effects need frames.
export function skyScene(
  w: number,
  left: number,
  span: number,
  now: number,
  disabled: ReadonlySet<Asset>,
  festivals: LifeMapFestival[] = [],
) {
  const clock = skyClock(now);
  const panels: { q: number; a: number; b: number; ids: Effect[] }[] = [];
  let animated = false;
  const first = quarterOf(left);
  const x = (q: number) => ((quarterStart(q) - left) * w) / span;
  const shared = new Set<Effect>();
  for (let q = first; x(q) < w; q++) {
    const a = x(q),
      b = x(q + 1);
    const ids = activeEffects(q % 4, q, clock, disabled).filter((id) => {
      if (id !== "clouds" && id !== "birds") return true;
      if (b > w * 0.1 && a < w * 0.9) shared.add(id);
      return false;
    });
    if (!ids.length) continue;
    panels.push({ q, a, b, ids });
    if (ids.some((id) => id !== "rainbow")) animated = true;
  }
  const width = Math.min(240, w * 0.55);
  const margin = ((width / 2) * span) / w;
  const accents = festivalDates(
    festivals,
    left - margin,
    left + span + margin,
  ).flatMap(({ day, festival }) => {
    const id = festival.effect;
    if (!id || disabled.has(id)) return [];
    if (id !== "rainbow") animated = true;
    return [{ id, day, x: ((day - left) * w) / span - width / 2, width }];
  });
  return {
    clock,
    shared,
    panels,
    accents,
    animated: animated || shared.size > 0,
  };
}

export function paintSky(
  c: Pen,
  w: number,
  h: number,
  scene: ReturnType<typeof skyScene>,
  t: number,
  dark: boolean,
  disabled: ReadonlySet<Asset>,
) {
  c.clearRect(0, 0, w, h);
  sky(c, w, h, scene.clock, disabled, dark);
  for (const { q, a, b, ids } of scene.panels) {
    c.save();
    c.beginPath();
    c.rect(a, 0, b - a, h);
    c.clip();
    const count = Math.max(1, Math.round((b - a) / 420)),
      width = (b - a) / count;
    for (
      let i = Math.max(0, Math.floor(-a / width));
      i < count && a + i * width < w;
      i++
    ) {
      c.save();
      c.translate(a + i * width, 0);
      for (const id of ids) {
        if (id === "rainbow" && i % 3 !== 0) continue;
        paintEffect(c, id, width, h, t, dark, false, q * 997 + i * 97);
      }
      c.restore();
    }
    c.restore();
  }
  for (const id of scene.shared) paintEffect(c, id, w, h, t, dark);
  for (const { id, day, x, width } of scene.accents) {
    c.save();
    c.translate(x, h * 0.09);
    paintEffect(c, id, width, h * 0.7, t, dark, false, day);
    c.restore();
  }
}
