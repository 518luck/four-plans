import { festivalDates } from "./festivals.ts";
import type { Almanac } from "../../../shared/pmo.ts";
import { festivalMarkers } from "./almanac.ts";
import { artwork, defaultSeason } from "./sceneryArt.ts";
import type { Asset } from "./sky.ts";
import { layoutScenery, season } from "./layoutScenery.ts";
import { routeScene, routeNodes } from "./templates.ts";
import { isRegional } from "./regions.ts";
import type {
  LifeMapFestival,
  LifeMapFlag,
  LifeMapPlace,
} from "../../../shared/contracts";
import {
  clamp,
  day,
  quarterOf,
  quarterStart,
  isoDate,
  visibleStops,
} from "./geometry.ts";

export type Hit = {
  x: number;
  y: number;
  bx: number;
  by: number;
  w: number;
  id: number;
  dir: number;
};
const date = (n: number) => new Date(n * day);
// Only the finite set of built-in silhouettes is cached.
const paths = new Map<string, Path2D>();
export const axisHeight = 54;

// Sample a cubic spline and retain a half-width for each depth.
export function sampleRoad(
  nodes: number[][],
  w: number,
  H: number,
  scale: number,
) {
  const pts = [];
  for (let l = 1; l < nodes.length; l++) {
    let A = nodes[l - 2] || [nodes[1][0] - w * 0.34, nodes[1][1]],
      B = nodes[l - 1],
      C = nodes[l],
      D = nodes[l + 1] || [B[0] + w * 0.34, B[1]];
    const steps = Math.max(
      8,
      Math.ceil(Math.hypot(C[0] - B[0], C[1] - B[1]) / 3),
    );
    for (let k = l > 1 ? 1 : 0; k <= steps; k++) {
      let t = k / steps,
        r = 1 - t;
      const start = r * r * (1 + 2 * t),
        end = t * t * (3 - 2 * t),
        tangent = 0.54 * t * r;
      const u =
        B[0] * start +
        C[0] * end +
        tangent * (r * (C[0] - A[0]) - t * (D[0] - B[0]));
      const o =
        B[1] * start +
        C[1] * end +
        tangent * (r * (C[1] - A[1]) - t * (D[1] - B[1]));
      const depth = clamp((o / H - 0.36) / 0.48, 0, 1);
      const size = (1.15 + 8.5 * depth ** 1.65) * scale;
      pts.push([u, o, size]);
    }
  }

  return pts;
}
export function paintMap(
  c: CanvasRenderingContext2D,
  W: number,
  H: number,
  left: number,
  span: number,
  focus: number,
  focusLabel: string,
  dark: boolean,
  flags: LifeMapFlag[],
  visibleDays: number,
  background: string,
  places: LifeMapPlace[],
  disabled: ReadonlySet<Asset> = new Set(),
  festivals: LifeMapFestival[] = [],
  almanac?: Almanac,
) {
  const hits: Hit[] = [];
  const S = W / span,
    tau = Math.PI * 2;
  let seed = 0;
  const rand = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const dot = (
    x: number,
    y: number,
    w: number,
    h: number,
    col: string | CanvasGradient,
    a = 1,
    r = 0,
  ) => {
    c.globalAlpha = a;
    c.fillStyle = col;
    c.beginPath();
    c.ellipse(x, y, w, h, r, 0, tau);
    c.fill();
  };
  function line(
    p: number[],
    col: string | CanvasGradient,
    w = 1,
    a = 1,
    fill = false,
  ) {
    c.globalAlpha = a;
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    if (fill) {
      c.fillStyle = col;
      c.fill();
    } else {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.stroke();
    }
  }
  function label(t: string, x: number, y: number, color: string, size = 13) {
    c.globalAlpha = 1;
    c.textAlign = "center";
    c.fillStyle = color;
    c.font = size + 'px "Songti SC",serif';
    c.fillText(t, x, y);
  }
  const ink = dark ? "#dce8e5" : "#354440";
  const halo = dark ? "#232829" : "#f6f8f8";
  const red = dark ? "#fa917e" : "#b34b37";
  const gold = dark ? "#eac073" : "#aa7c32";
  const palette = dark
    ? ["#a3c6dd", "#e4a7b1", "#8cc8b4", "#dbb579"]
    : ["#536f87", "#a45d64", "#34725e", "#93642d"];
  const X = (d: number) => (d - left) * S;
  const stops = visibleStops(flags, left, span);
  const scale = clamp(Math.sqrt(S / 3), 0.76, 1.85);
  // Anchor the height samples to the timeline across scroll buffer refills.
  const firstBin = Math.floor((left * S) / 16) - 16;
  const binAt = (x: number) => Math.floor((left * S + x) / 16) - firstBin;
  const top = new Float32Array(Math.ceil(W / 16) + 33).fill(H);
  const bottom = new Float32Array(top.length);
  const peaks: {
    cx: number;
    radius: number;
    h: number;
    front: boolean;
    col: string;
    key: number;
  }[] = [];
  const lanes = terrain();
  // Keep the whole crown clear of every hairpin in the same horizontal band.
  function bounds(x: number, radius: number) {
    const pad = radius * 0.36 + 10;
    let high = H,
      low = 0;
    for (
      let i = Math.max(0, binAt(x - pad));
      i <= Math.min(top.length - 1, binAt(x + pad));
      i++
    ) {
      high = Math.min(high, top[i]);
      low = Math.max(low, bottom[i]);
    }
    return [high, low];
  }
  // Back translucent ink with opaque paper without covering earlier strokes.
  function maskSky(path?: Path2D) {
    c.save();
    c.globalCompositeOperation = "destination-over";
    c.globalAlpha = 1;
    c.fillStyle = background;
    if (path) c.fill(path);
    else c.fill();
    c.restore();
  }
  function hills(
    x: number,
    y: number,
    w: number,
    h: number,
    col: string,
    alpha: number,
    n: number,
    foreground = false,
  ) {
    const [high] = bounds(x, w);
    if (!foreground && y - h * 0.68 > high - 12) y = high - 12 + h * 0.68;
    seed = n;
    const g = c.createLinearGradient(0, y - h, 0, y);
    g.addColorStop(0, col);
    g.addColorStop(1, col + "00");
    c.beginPath();
    c.moveTo(x - w, y);
    for (let i = 1; i <= 48; i++) {
      const t = i / 24 - 1;
      let z =
        (1 - Math.abs(t)) ** 1.6 *
          (0.91 + 0.08 * Math.sin(t * 14 + n) + 0.1 * rand()) +
        0.12 * Math.sin(t * 6) ** 2;
      c.lineTo(x + t * w, y - h * z);
    }
    c.fillStyle = g;
    c.globalAlpha = alpha;
    c.fill();
    maskSky();
  }
  function landscape() {
    c.clearRect(0, 0, W, H + axisHeight);
    const q = quarterOf(left);
    let last = -60;
    for (let i = q - 2; i <= q + Math.ceil(span / 89) + 2; i++) {
      let d = quarterStart(i),
        k = i % 4;
      let a = X(d),
        b = X(quarterStart(i + 1)),
        x = (a + b) / 2,
        col = palette[k];
      if (x >= 22 && x < W - 22 && x - last > 64) {
        label("冬春夏秋"[k], x, 32, col, 15);
        line([x - 6, 41, x + 6, 41], col, 1, 0.65);
        last = x;
      }

      let u = a + (b - a) * 0.32,
        w = Math.min(240, Math.max(118, (b - a) * 0.84));
      if (u < -w * 2 || u > W + w * 2) continue;
      let y = H * (0.53 + 0.065 * Math.sin(i * 7));
      hills(u, y, w, H * 0.32, col, 0.21, i);
      hills(u + w * 0.33, y + 8, w * 0.74, H * 0.23, ink, 0.15, i + 2);
      hills(u - w * 0.24, y + 14, w * 0.55, H * 0.16, col, 0.14, i + 5);
    }
  }
  c.lineCap = "round";
  c.lineJoin = "round";
  landscape();
  const tx = X(focus);
  c.save();
  c.beginPath();
  c.rect(0, 0, W, H);
  c.clip();

  const wash = c.createLinearGradient(0, H * 0.36, 0, H);
  const mist = dark ? "#97b8af" : "#c2ae86";
  wash.addColorStop(0, mist + "00");
  wash.addColorStop(0.52, mist + "26");
  wash.addColorStop(1, mist + "00");
  c.globalAlpha = 1;
  c.fillStyle = wash;
  c.fillRect(0, 0, W, H);
  const step = 185;
  for (
    let n = Math.floor((left * S) / step) - 1;
    n <= Math.ceil((left * S + W) / step) + 1;
    n++
  ) {
    const x = n * step - left * S,
      col = palette[season((n * step) / S)];
    if (visibleDays <= 90) {
      hills(
        x + 26,
        H * 0.58,
        212,
        H * (0.25 + 0.15 * Math.sin(n * 42)),
        col,
        0.3,
        n,
      );
      hills(x - 12, H * 0.56, 160, H * 0.22, ink, 0.13, n + 8);
    }
    seed = n * 77;
    for (let j = 0; j < 32; j++) {
      const u = x + rand() * step,
        y = H * (0.46 + rand() * 0.47);
      dot(
        u,
        y,
        rand() * 17,
        1 + rand() * 4,
        col,
        0.05 + rand() * 0.05,
        rand() * 0.34 - 0.17,
      );
      if (rand() < 0.4)
        for (let k = -1; k <= 1; k++)
          line([u, y, u + k * 2, y - rand() * 4], ink, 0.75, 0.35);
    }
  }
  function terrain() {
    const lanes: { pts: number[][]; key: number }[] = [];

    for (let i = 1; i < stops.length; i++) {
      let p = stops[i - 1],
        f = stops[i],
        a = X(p.d),
        b = X(f.d),
        dx = b - a;
      if (b < -160 || a > W + 160) continue;
      const count = Math.max(1, Math.round(dx / 335)),
        width = dx / count;
      // Subdivide long stretches with stable bends, even when both flags are offscreen.
      const anchor = (j: number) => {
        if (!j) return [a, p.y * H];
        if (j === count) return [b, f.y * H];
        seed = p.d * 73 + j * 3518;
        return [
          a + (j + rand() * 0.28 - 0.14) * width,
          H * (j % 2 ? 0.44 + rand() * 0.095 : 0.66 + rand() * 0.105),
        ];
      };
      for (
        let j = Math.max(0, Math.floor(-a / (width || 1)) - 1);
        j < count;
        j++
      ) {
        const [x, y] = anchor(j),
          [end, z] = anchor(j + 1),
          w = end - x,
          v = z - y;
        if (x > W + 150) break;
        const key = p.d * 113 + f.d * 17 + j * 377;
        const col = palette[season(left + (x + w * 0.5) / S)];
        const scene = routeScene(w, v / H, key);
        const pts = sampleRoad(routeNodes(scene, x, y, end, z, H), w, H, scale);
        lanes.push({ pts, key });
        for (const [px, py, r] of pts) {
          const bin = binAt(px);
          if (bin < 0 || bin >= top.length) continue;
          top[bin] = Math.min(top[bin], py - r);
          bottom[bin] = Math.max(bottom[bin], py + r);
        }
        if (w < 72) continue;
        for (const [i, [u, spread, height]] of scene.peaks.entries()) {
          const cx = x + u * w,
            radius = Math.min(215, spread * w);
          const h = Math.min(Math.abs(height) * H, radius * 1.2);
          peaks.push({
            cx,
            radius,
            h,
            front: height < 0,
            col,
            key: key + i * 17,
          });
        }
      }
    }
    return lanes;
  }
  for (const { cx, radius, h, front, col, key } of peaks) {
    const [high, low] = bounds(cx, radius);
    if (!low) continue;
    if (front) {
      const height = Math.min(h, H - low - 16);
      if (height > 15)
        hills(cx, low + height + 16, radius, height, col, 0.38, key, true);
    } else if (high > 64) {
      hills(cx, high + 6, radius, Math.min(h, high - 42), col, 0.4, key);
    }
  }
  const dates = festivalDates(festivals, left - 100 / S, left + span + 100 / S);
  // Keep the focused celebration visible when nearby dates compete for space.
  dates.sort((a, b) => Number(b.day === focus) - Number(a.day === focus));
  for (const { x, y, scale, piece, day, opacity: strength } of layoutScenery(
    left,
    span,
    S,
    H,
    stops,
    disabled,
    bounds,
    places,
    dates,
  )) {
    const fixed = defaultSeason(piece);
    const paletteIndex = fixed < 0 ? season(day) : fixed;
    if (!isRegional(piece) && piece !== "mist" && piece !== "reeds") {
      hills(
        x,
        y + 33 * scale,
        112 * scale,
        55 * scale,
        palette[paletteIndex],
        0.22,
        day,
        true,
      );
    }
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    c.translate(-60, -55);
    const { rock, layers } = artwork(piece, paletteIndex, dark);
    const wash = c.createLinearGradient(0, 0, 0, 60);
    wash.addColorStop(0, rock);
    wash.addColorStop(0.62, rock + "bd");
    wash.addColorStop(1, rock + "00");
    for (const { d, fill, opacity, transform } of layers) {
      c.fillStyle = fill === "wash" ? wash : fill;
      c.globalAlpha = opacity * strength;
      if (transform) {
        c.save();
        c.translate(transform[0], transform[1]);
        c.scale(transform[2], transform[2]);
      }
      let path = paths.get(d);
      if (!path) {
        path = new Path2D(d);
        paths.set(d, path);
      }
      c.fill(path);
      if (fill === "wash") maskSky(path);
      if (transform) c.restore();
    }
    c.restore();
  }
  // Carry the ground downslope from the road, fading in broken layers.
  for (const { pts, key } of lanes) {
    seed = key;
    const bank: number[] = [];
    for (const [x, y] of pts) bank.push(x, y);
    for (const depth of [1, 2, 3.6]) {
      const slope = bank.slice();
      for (let i = pts.length - 1; i >= 0; i--) {
        const [x, y, r] = pts[i];
        const drop =
          r *
          (0.5 +
            depth *
              (0.64 + Math.sin((x + left * S) * 0.08) * 0.16 + rand() * 0.15));
        slope.push(x - drop * 0.38, y + drop);
      }
      line(
        slope,
        depth === 1 ? "#493c2c" : mist,
        1,
        depth === 1 ? 0.46 : 0.075,
        true,
      );
    }
  }
  const dirt = c.createLinearGradient(0, H * 0.38, 0, H * 0.85);
  dirt.addColorStop(0, dark ? "#95938a" : "#b6ab96");
  dirt.addColorStop(0.55, dark ? "#b29e81" : "#c6ae88");
  dirt.addColorStop(1, dark ? "#bc9b70" : "#b99365");
  let walker = null;
  // Project both road edges separately so nearby turns have a wider footprint.
  for (const { pts, key } of lanes) {
    seed = key;
    // Walk one edge forward and the other backward in one packed polygon.
    const edges = new Array<number>(pts.length * 4);
    for (let i = 0; i < pts.length; i++) {
      let [x, y, r] = pts[i],
        a = pts[i - 1] || pts[i],
        b = pts[i + 1] || pts[i];
      if (a[0] <= tx && x > tx)
        walker = a[1] + ((y - a[1]) * (tx - a[0])) / (x - a[0]);
      let dx = b[0] - a[0],
        dy = b[1] - a[1],
        len = Math.hypot(dx, dy * 1.8) || 1;
      for (let j = 0; j < 2; j++) {
        let m = (j ? 1 : -1) * r * (0.88 + rand() * 0.24);
        const index = j ? edges.length - 2 - i * 2 : i * 2;
        edges[index] = x - (dy * 1.8 * m) / len;
        edges[index + 1] = y + (dx * 0.49 * m) / len;
      }
    }
    // Round the shared end of each ribbon so turns cannot open a wedge at a flag.
    const [endX, endY, radius] = pts[pts.length - 1];
    dot(endX, endY, radius, radius * 0.49, dirt, 0.95);
    line(edges, dirt, 1, 0.95, true);
    for (let i = 1; i < pts.length; i++) {
      let [x, y, r] = pts[i],
        forward = rand() < 0.5,
        index = forward ? i * 2 : edges.length - 2 - i * 2,
        previous = index + (forward ? -2 : 2),
        u = edges[index],
        v = edges[index + 1];
      if (r > 3 && rand() < 0.45)
        dot(
          u,
          v,
          1 + rand() * r * 0.55,
          0.4 + rand() * r * 0.18,
          dark ? "#44483d" : "#867451",
          0.52,
        );
      if (rand() < 0.32)
        line(
          [edges[previous], edges[previous + 1], u, v],
          "#72532e",
          0.75,
          0.55,
        );
      let t = rand();
      dot(
        x + (u - x) * t,
        y + (v - y) * t,
        0.3 + rand() * r * 0.22,
        rand() * 0.65 + 0.15,
        rand() < 0.56 ? "#79522f" : "#fbfaf5",
        0.39,
      );
      if (rand() < 0.23) {
        const px = u + (u - x) * 0.38,
          py = v + (v - y) * 0.38;
        dot(px, py, rand() * 2 + 0.5, rand() * 1.15 + 0.4, "#716756", 0.8);
        if (r > 4 && rand() < 0.32) {
          const size = Math.min(5, r * 0.38);
          for (let k = -1; k <= 1; k++) {
            const h = size * (0.38 + rand() * 0.62);
            dot(
              px + k * size * 0.7,
              py - h * 0.55,
              h,
              h * 0.75,
              dark ? "#4b594b" : "#85896a",
              0.85,
            );
          }
        } else if (rand() < 0.44)
          for (let n = -1; n < 2; n++)
            line(
              [px, py, px + n * 2, py - 2 - rand() * 4],
              dark ? "#94a395" : "#586956",
              0.8,
              0.72,
            );
      }
    }
  }
  if (walker !== null) {
    dot(tx, walker, 4.5, 4.5, halo);
    dot(tx, walker, 3, 3, red);
  }
  c.restore();
  function markers() {
    const boxes: number[][] = [];
    for (const f of stops) {
      let x = X(f.d),
        y = f.y * H;
      if (x < 0 || x > W) continue;
      const dir = x > W - 26 ? -1 : 1,
        col = f.completedOn ? gold : red;
      dot(x, y, 6, 1.3, ink, 0.5);
      line([x, y, x, y - 34], ink, 1.4);
      c.save();
      c.translate(x, y - 32);
      c.scale(dir, 1);
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(9, -5, 13, 5, 24, 0);
      c.lineTo(19, 7);
      c.lineTo(23, 12);
      c.bezierCurveTo(13, 16, 9, 7, 0, 12);
      c.fillStyle = col;
      c.fill();
      c.restore();
      let t =
          [...f.title].length > 6
            ? [...f.title].slice(0, 5).join("") + "…"
            : f.title,
        w = 14 + t.length * 14,
        bx = clamp(x, w / 2 + 2, W - w / 2 - 2),
        by = y - 46;
      const show = !boxes.some(
        ([a, b, z]) =>
          Math.abs(bx - a) < (w + z) / 2 + 4 && Math.abs(b - by) < 27,
      );
      if (show) {
        boxes.push([bx, by, w]);
        c.font = '14px "Songti SC",serif';
        c.textAlign = "center";
        c.lineWidth = 4;
        c.strokeStyle = halo;
        c.strokeText(t, bx, by);
        label(t, bx, by, ink, 14);
      }
      hits.push({ x, y, bx, by, w: show ? w : 0, id: f.id, dir });
    }
  }
  markers();
  line([0, H, W, H], ink, 1, 0.23);
  const captions: { x: number; half: number }[] = [];
  const marks = [
    ...dates.map(({ day, festival }) => ({ day, name: festival.name })),
    ...festivalMarkers(left, left + span, almanac),
  ];
  marks.sort((a, b) => Number(b.day === focus) - Number(a.day === focus));
  for (const { day, name } of marks) {
    const x = X(day);
    if (x < 0 || x > W) continue;
    dot(x, H - 4, 2, 2, red);
    const chars = [...name];
    const title = chars.length > 6 ? chars.slice(0, 5).join("") + "…" : name;
    const half = Math.min(6, chars.length) * 7 + 5;
    if (captions.some((item) => Math.abs(item.x - x) < half + item.half))
      continue;
    captions.push({ x, half });
    label(title, x, H - 12, red);
  }
  let last = -40;
  const interval = Math.ceil(48 / S);
  for (let d = Math.ceil(left); d <= left + span; d++) {
    const x = X(d),
      dt = date(d),
      m = dt.getUTCMonth(),
      dayNum = dt.getUTCDate(),
      first = dayNum === 1;
    if (first || visibleDays <= 100 || dayNum % 5 === 0)
      line([x, H, x, H + (first ? 9 : 4)], ink, 1, 0.32);
    if (x < 24 || x > W - 24 || x - last < 45 || Math.abs(x - tx) < 44)
      continue;
    if (first || (visibleDays <= 100 && (dayNum - 1) % interval === 0)) {
      label(
        first
          ? m === 0
            ? dt.getUTCFullYear() + "年"
            : m + 1 + "月"
          : m + 1 + "/" + dayNum,
        x,
        H + 29,
        dark ? "#b6c8c6" : "#53645e",
      );
      last = x;
    }
  }
  if (tx >= 0 && tx < W) {
    let xx = clamp(tx, 28, W - 28);
    dot(tx, H, 3, 3, red);
    label(focusLabel, xx, H + 20, red);
    label(isoDate(focus).slice(5).replace("-", "."), xx, H + 37, red);
  }
  return hits;
}
