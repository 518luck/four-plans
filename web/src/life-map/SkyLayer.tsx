import { useEffect, useRef, type RefObject } from "react";
import { paintSky, paintEffect } from "./paintSky";
import { effects, type Asset, type Effect } from "./sky";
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
    const staticSky = Object.keys(effects).every((id) =>
      disabled.has(id as Effect),
    );
    let w = 0,
      h = 0,
      visible = false,
      frame = 0,
      timer = 0;
    function draw() {
      if (!visible || document.hidden || !w || !h) return;
      paintSky(
        c,
        w,
        h,
        base + offset.current,
        span,
        Date.now(),
        motion.matches ? 0 : performance.now() / 1000,
        dark,
        disabled,
      );
    }
    function refresh() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (!visible || document.hidden || !w || !h) return;
      draw();
      timer = window.setTimeout(
        () => {
          frame = requestAnimationFrame(refresh);
        },
        motion.matches || staticSky ? 30000 : 30,
      );
    }
    function scroll() {
      if (motion.matches || staticSky) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(refresh);
      }
    }
    const resize = new ResizeObserver(([entry]) => {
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

export function EffectPreview({ id, dark }: { id: Effect; dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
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
      c.fillStyle = evening || dark ? "#122433" : "#47666a";
      for (let i = 0; i < 3; i++) {
        c.globalAlpha = 0.15 + i * 0.11;
        c.beginPath();
        c.moveTo(0, 92);
        for (let x = 0; x <= 200; x += 4)
          c.lineTo(
            x,
            66 +
              i * 9 -
              14 * Math.cos(x * 0.033 + i * 2) +
              3 * Math.sin(0.15 * x + i) +
              2 * Math.cos(0.53 * x),
          );
        c.lineTo(200, 92);
        c.fill();
      }
    }
    function animate(time: number) {
      draw((time - start) / 1000);
      frame = requestAnimationFrame(animate);
    }
    function play() {
      if (!frame && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        start = performance.now();
        frame = requestAnimationFrame(animate);
      }
    }
    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      draw(0);
    }
    stop();
    host.addEventListener("pointerenter", play);
    host.addEventListener("pointerleave", stop);
    host.addEventListener("focusin", play);
    host.addEventListener("focusout", stop);
    return () => {
      cancelAnimationFrame(frame);
      host.removeEventListener("pointerenter", play);
      host.removeEventListener("pointerleave", stop);
      host.removeEventListener("focusin", play);
      host.removeEventListener("focusout", stop);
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
