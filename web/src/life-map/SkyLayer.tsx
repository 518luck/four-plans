import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { paintSky, paintEffect, skyScene } from "./paintSky";
import type { Asset, Effect } from "./sky";
import { axisHeight } from "./paintMap";

type Props = {
  dark: boolean;
  disabled: ReadonlySet<Asset>;
  offset: RefObject<number>;
  base: number;
  span: number;
  viewport: RefObject<HTMLSpanElement | null>;
};
export default function SkyLayer({
  dark,
  disabled,
  offset,
  base,
  span,
  viewport,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!,
      host = viewport.current!,
      c = el.getContext("2d")!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let scene: ReturnType<typeof skyScene> | undefined;
    let lastOffset = NaN,
      lastTick = -1;
    let w = 0,
      h = 0,
      visible = false,
      frame = 0,
      timer = 0;
    function refresh() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (!visible || document.hidden || !w || !h) return;
      const now = Date.now(),
        tick = Math.floor(now / 30000);
      if (!scene || lastOffset !== offset.current || lastTick !== tick) {
        lastOffset = offset.current;
        lastTick = tick;
        scene = skyScene(w, base + lastOffset, span, now, disabled);
      }
      paintSky(
        c,
        w,
        h,
        scene,
        motion.matches ? 0 : performance.now() / 1000,
        dark,
        disabled,
      );
      timer = window.setTimeout(
        () => {
          frame = requestAnimationFrame(refresh);
        },
        motion.matches || !scene.animated ? 30000 : 30,
      );
    }
    function scroll() {
      if (motion.matches || !scene?.animated) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(refresh);
      }
    }
    const resize = new ResizeObserver(([entry]) => {
      scene = undefined;
      w = entry.contentRect.width;
      h = entry.contentRect.height;
      const ratio = Math.min(devicePixelRatio, 1.5);
      el.width = Math.round(w * ratio);
      el.height = Math.round(h * ratio);
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      refresh();
    });
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    observer.observe(el);
    resize.observe(el);
    motion.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
    host.addEventListener("scroll", scroll);
    return () => {
      observer.disconnect();
      resize.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
      host.removeEventListener("scroll", scroll);
    };
  }, [dark, disabled, offset, base, span, viewport]);
  return (
    <canvas
      ref={canvas}
      className="map-sky"
      style={{ height: "calc(100% - " + axisHeight + "px)" }}
      aria-hidden="true"
    />
  );
}

const ridges = Array.from({ length: 3 }, (_, i) => {
  const path = new Path2D();
  path.moveTo(0, 92);
  for (let x = 0; x <= 200; x += 4)
    path.lineTo(
      x,
      66 +
        i * 9 -
        14 * Math.cos(x * 0.033 + i * 2) +
        3 * Math.sin(0.15 * x + i) +
        2 * Math.cos(0.53 * x),
    );
  path.lineTo(200, 92);
  return path;
});

export function EffectPreview({ id, dark }: { id: Effect; dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      host = el.closest("label")!,
      c = el.getContext("2d")!;
    const night = (
      ["moon", "stars", "meteor", "lantern", "firefly"] as Effect[]
    ).includes(id);
    const evening = night || id === "storm";
    const color = evening
      ? "#273953"
      : id === "sunset"
        ? "#df9984"
        : id === "sunrise"
          ? "#f5d091"
          : dark
            ? "#455666"
            : "#c7dae4";
    c.setTransform(2, 0, 0, 2, 0, 0);
    const sky = c.createLinearGradient(0, 0, 0, 92);
    sky.addColorStop(0, color);
    sky.addColorStop(1, evening ? "#6c8194" : dark ? "#283639" : "#eff1ec");
    let frame = 0,
      start = 0;
    function draw(t: number) {
      c.globalAlpha = 1;
      c.fillStyle = sky;
      c.fillRect(0, 0, 200, 92);
      paintEffect(c, id, 200, 92, t, dark || evening, true);
      if (
        id === "sunrise" ||
        id === "sunset" ||
        id === "sun" ||
        id === "moon"
      ) {
        c.globalAlpha = 1;
        c.fillStyle = sky;
        for (const ridge of ridges) c.fill(ridge);
      }
      c.fillStyle = evening || dark ? "#122433" : "#47666a";
      for (let i = 0; i < 3; i++) {
        c.globalAlpha = 0.15 + i * 0.11;
        c.fill(ridges[i]);
      }
    }
    // IntersectionObserver runs after paint. Fill new previews before the first frame.
    draw(0);
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false,
      last = -Infinity;
    function animate(time: number) {
      if (time - last >= 1000 / 30 - 1) {
        draw((time - start) / 1000);
        last = time;
      }
      frame = requestAnimationFrame(animate);
    }
    function sync() {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
        draw(0);
      }
      if (!visible || document.hidden) return;
      if (
        !motion.matches &&
        id !== "sun" &&
        id !== "moon" &&
        id !== "rainbow" &&
        host.matches(":hover, :focus-within")
      ) {
        last = start = performance.now();
        frame = requestAnimationFrame(animate);
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(el);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    host.addEventListener("pointerenter", sync);
    host.addEventListener("pointerleave", sync);
    host.addEventListener("focusin", sync);
    host.addEventListener("focusout", sync);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      cancelAnimationFrame(frame);
      host.removeEventListener("pointerenter", sync);
      host.removeEventListener("pointerleave", sync);
      host.removeEventListener("focusin", sync);
      host.removeEventListener("focusout", sync);
    };
  }, [id, dark]);
  return (
    <canvas
      width={400}
      height={184}
      className="scenery-art"
      ref={ref}
      aria-hidden="true"
    />
  );
}
