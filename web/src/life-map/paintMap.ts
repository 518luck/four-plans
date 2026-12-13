import type { LifeMapFlag } from "../../../shared/contracts";
import { clamp, day, dayNumber, isoDate } from "./geometry.ts";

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
const month = (n: number) => date(n).getUTCMonth();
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
      let [u, o] = [0, 1].map(
        (q) =>
          B[q] * r * r * (1 + 2 * t) +
          C[q] * t * t * (3 - 2 * t) +
          0.54 * t * r * (r * (C[q] - A[q]) - t * (D[q] - B[q])),
      );
      const depth = clamp((o / H - 0.36) / 0.48, 0, 1);
      let size = (1.25 + 13 * depth ** 2) * scale;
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
  today: number,
  preview: boolean,
  dark: boolean,
  flags: LifeMapFlag[],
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
    col: string,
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
  function season(d: number) {
    return Math.floor(((month(d) + 1) % 12) / 3);
  }
  const X = (d: number) => (d - left) * S;
  function hills(
    x: number,
    y: number,
    w: number,
    h: number,
    col: string,
    alpha: number,
    n: number,
  ) {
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
  }
  function landscape() {
    c.clearRect(0, 0, W, H + axisHeight);
    let dt = date(left),
      year = dt.getUTCFullYear(),
      q = year * 4 + Math.floor((dt.getUTCMonth() + 1) / 3);
    let last = -60;
    for (let i = q - 2; i <= q + Math.ceil(span / 89) + 2; i++) {
      let d = Date.UTC(Math.floor(i / 4), (i % 4) * 3 - 1, 1) / day,
        k = i % 4;
      let a = X(d),
        b = X(Date.UTC(Math.floor(i / 4), k * 3 + 2, 1) / day),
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
    if (span < 90 || W < 400) {
      const k = season(left + span * 0.5);
      hills(W * 0.78, H * 0.35, W * 0.42, H * 0.15, palette[k], 0.13, k);
    }
  }
  c.lineCap = "round";
  c.lineJoin = "round";
  landscape();
  const tx = X(today);
  dot(tx + 29, H * 0.195, 12, 12, "#ce634a", 0.8);
  for (let i = 0; i < 3; i++) {
    let x = tx - 24 - i * 14,
      y = H * 0.22 + Math.sin(i) * 6 + i * 3;
    line(
      [x - 4, y - 2, x - 1, y - 1, x, y, x + 2, y - 3, x + 4, y - 3],
      ink,
      1,
      0.78,
    );
  }
  const stops = flags.map((f) => ({ ...f, d: dayNumber(f.targetOn) }));
  c.save();
  c.beginPath();
  c.rect(0, 0, W, H);
  c.clip();
  const scale = clamp(Math.sqrt(S / 3), 0.76, 1.85);
  const wash = c.createLinearGradient(0, H * 0.36, 0, H);
  const mist = dark ? "#97b8af" : "#c2ae86";
  wash.addColorStop(0, mist + "00");
  wash.addColorStop(0.52, mist + "26");
  wash.addColorStop(1, mist + "00");
  c.globalAlpha = 1;
  c.fillStyle = wash;
  c.fillRect(0, 0, W, H);
  function pine(x: number, y: number, h: number) {
    line([x, y, x - h * 0.04, y - h * 0.73, x, y - h], ink, h * 0.045, 0.87);
    for (let i = 1; i <= 7; i++) {
      let u = x + (i % 2 ? 1 : -1) * h * (0.035 + 0.018 * i),
        v = y - h + h * 0.098 * i;
      dot(
        u,
        v,
        h * (0.06 + 0.017 * i),
        h * 0.042,
        ink,
        0.81,
        (i % 2 ? -1 : 1) * 0.19,
      );
      dot(u - h * 0.035, v - h * 0.04, h * 0.083, h * 0.036, ink, 0.6);
    }
  }
  const step = 185;
  for (
    let n = Math.floor((left * S) / step) - 1;
    n <= Math.ceil((left * S + W) / step) + 1;
    n++
  ) {
    const x = n * step - left * S,
      col = palette[season((n * step) / S)];
    if (span <= 90) {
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
    const foreground: [number, number, number, string, number][] = [],
      lanes: { pts: number[][]; key: number }[] = [];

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
          H * (j % 2 ? 0.44 + rand() * 0.095 : 0.747 + rand() * 0.09),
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
        seed = key;
        const col = palette[season(left + (x + w * 0.5) / S)];
        const bend = rand();
        const nodes = [
          [x, y],
          [end, z],
        ];
        if (w > 200) {
          let m = x + w * (0.42 + rand() * 0.18),
            h = H * (0.12 + rand() * 0.08);
          if (Math.abs(v) < H * 0.19) {
            const far = Math.max(0.36 * H, Math.min(y, z) - h * 1.18),
              near = Math.min(H * 0.85, Math.max(y, z) + h * 0.82);
            nodes.splice(
              1,
              0,
              [x + w * 0.21, near],
              [m + w * 0.14, near - 12],
              [m - w * 0.08, far + 16],
              [m + w * 0.04, far],
              [x + w * 0.85, far + 15],
            );
          } else
            nodes.splice(
              1,
              0,
              [x + w * 0.22, y + v * 0.07],
              [m + w * 0.12, y + v * 0.34],
              [m - w * 0.08, y + v * 0.69],
              [x + w * 0.78, z - v * 0.1],
            );
        } else if (w > 55) {
          const s = Math.min(24, w * 0.14);
          if (Math.abs(v) < H * 0.13)
            nodes.splice(
              1,
              0,
              [x + w * 0.23, y + s * 0.56],
              [x + w * 0.68, z - 1.6 * s],
            );
          else if (bend < 0.54)
            nodes.splice(
              1,
              0,
              [x + w * 0.52, y + v * 0.22],
              [x + w * 0.36, y + v * 0.58],
              [x + w * 0.77, z - v * 0.14],
            );
          else
            nodes.splice(
              1,
              0,
              [x + w * 0.24, y + v * 0.08],
              [x + w * 0.66, y + v * 0.72],
            );
        } else
          nodes.splice(1, 0, [x + 12, y + v * 0.42], [end - 7, y + v * 0.72]);
        const pts = sampleRoad(nodes, w, H, scale);
        lanes.push({ pts, key });
        if (w > 85 && (w > 200 || key % 3 === 0)) {
          let idx = Math.floor(pts.length * (w > 200 ? 0.71 : 0.49)),
            [u, o] = pts[idx];
          u = clamp(u, x + w * 0.27, end - w * 0.27);
          let radius = Math.min(132, w * 0.46);
          foreground.push([
            u,
            o - H * (w > 200 ? 0.085 : 0.05),
            radius,
            col,
            key,
          ]);
        }
        const peak = x + w * (0.25 + 0.48 * bend);
        hills(
          peak,
          Math.min(y, z) + 35,
          Math.max(80, w * 0.68),
          Math.min(Math.min(y, z) - 12, H * 0.25),
          col,
          0.31,
          key,
        );
      }
    }
    return { foreground, lanes };
  }
  const { foreground, lanes } = terrain();
  let walker = null;
  // Project both road edges separately so nearby turns have a wider footprint.
  for (const { pts, key } of lanes) {
    seed = key;
    const edges: number[][][] = [[], []];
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
        let m = (j ? 1 : -1) * r * (0.95 + rand() * 0.1);
        edges[j].push([x - (dy * 1.8 * m) / len, y + (dx * 0.49 * m) / len]);
      }
    }
    const dirt = c.createLinearGradient(0, H * 0.38, 0, H * 0.85);
    dirt.addColorStop(0, "#b09b7e");
    dirt.addColorStop(0.55, "#c8a677");
    dirt.addColorStop(1, "#c59965");
    line(edges[0].concat([...edges[1]].reverse()).flat(), dirt, 1, 0.95, true);
    for (let i = 1; i < pts.length; i++) {
      let [x, y, r] = pts[i],
        j = rand() < 0.5 ? 0 : 1,
        [u, v] = edges[j][i];
      if (rand() < 0.32)
        line([...edges[j][i - 1], u, v], "#72532e", 0.75, 0.55);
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
        dot(px, py, rand() * 2 + 0.5, rand() * 1.15 + 0.4, ink, 0.57);
        if (rand() < 0.44)
          for (let n = -1; n < 2; n++)
            line([px, py, px + n * 2, py - 2 - rand() * 4], ink, 0.65, 0.57);
      }
    }
  }
  // Paint the near hills last to hide part of the road.
  for (let [x, y, w, col, key] of foreground) {
    seed = key;
    const edge = (t: number) =>
      y +
      Math.pow(Math.abs(t), 5) * Math.max(0, H - y - w * 0.65) +
      Math.pow(Math.abs(t), 1.37) * w * (t > 0 ? 0.69 : 0.9) +
      Math.sin(t * 9) * 3 +
      Math.cos(t * 18) * 1.1;
    c.save();
    c.beginPath();
    for (let i = -36; i <= 36; i++)
      c.lineTo(x + (w * i) / 36, edge(i / 36) + rand() * 1.8);
    c.lineTo(x + w, H + 80);
    c.lineTo(x - w, H + 80);
    c.clip();
    const g = c.createLinearGradient(0, y, 0, Math.max(y + w * 1.18, H * 0.95));
    g.addColorStop(0, dark ? "#303d40" : "#d4d5c6");
    g.addColorStop(0.52, dark ? "#354343" : "#e8e5d9");
    g.addColorStop(0.77, dark ? "#354343" : "#eeeadd");
    g.addColorStop(1, dark ? "#35434300" : "#eeeadd00");
    c.globalAlpha = 1;
    c.fillStyle = g;
    c.fillRect(x - w, y - 8, w * 2, H);
    const shade = c.createLinearGradient(0, y, 0, y + w * 0.78);
    shade.addColorStop(0, col);
    shade.addColorStop(1, col + "00");
    c.globalAlpha = 0.45;
    c.fillStyle = shade;
    c.fillRect(x - w, y - 8, w * 2, H);
    for (let i = 0; i < 44; i++) {
      let t = rand() * 1.6 - 0.8,
        u = x + w * t,
        v = edge(t) + rand() * w * 0.28;
      line([u, v, u - w * 0.11, v + w * 0.09], ink, 0.5 + rand() * 1.4, 0.08);
    }
    c.restore();
    for (let i = 0; i < 4; i++) {
      let t = rand() * 0.61 - 0.36;
      pine(x + t * w, edge(t) + 4, w * (0.15 + rand() * 0.22));
    }
  }
  // Fade only the landscape into the workspace. Flags and ticks stay crisp.
  const edges = c.createLinearGradient(0, 0, W, 0);
  const inset = Math.min(0.07, 48 / W);
  edges.addColorStop(0, "transparent");
  edges.addColorStop(inset, ink);
  edges.addColorStop(1 - inset, ink);
  edges.addColorStop(1, "transparent");
  c.globalCompositeOperation = "destination-in";
  c.globalAlpha = 1;
  c.fillStyle = edges;
  c.fillRect(0, 0, W, H);
  c.restore();
  if (
    walker !== null &&
    !foreground.some(([x, y, w]) => Math.abs(x - tx) < w * 0.65 && walker > y)
  ) {
    dot(tx, walker, 4.5, 4.5, halo);
    dot(tx, walker, 3, 3, red);
  }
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
  let last = -40;
  const interval = Math.ceil(48 / S);
  for (let d = Math.ceil(left); d <= left + span; d++) {
    const x = X(d),
      dt = date(d),
      m = month(d),
      dayNum = dt.getUTCDate(),
      first = dayNum === 1;
    if (first || span <= 100 || dayNum % 5 === 0)
      line([x, H, x, H + (first ? 9 : 4)], ink, 1, 0.32);
    if (x < 24 || x > W - 24 || x - last < 45 || Math.abs(x - tx) < 44)
      continue;
    if (first || (span <= 100 && (dayNum - 1) % interval === 0)) {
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
    label(!preview ? "今天" : "预演", xx, H + 20, red);
    label(isoDate(today).slice(5).replace("-", "."), xx, H + 37, red);
  }
  return hits;
}
