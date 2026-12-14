import type { LifeMapFestival } from "../../../shared/contracts";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { paintSky, skyScene } from "./paintSky";
import type { Asset, Effect } from "./sky";
import { createAlbumPreview } from "./albumArt";
import { axisHeight } from "./paintMap";

type Props = {
  dark: boolean;
  disabled: ReadonlySet<Asset>;
  festivals: LifeMapFestival[];
  offset: RefObject<number>;
  base: number;
  span: number;
  viewport: RefObject<HTMLSpanElement | null>;
};
export default function SkyLayer({
  dark,
  disabled,
  festivals,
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
        scene = skyScene(w, base + lastOffset, span, now, disabled, festivals);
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
  }, [dark, disabled, festivals, offset, base, span, viewport]);
  return (
    <canvas
      ref={canvas}
      className="map-sky"
      style={{ height: "calc(100% - " + axisHeight + "px)" }}
      aria-hidden="true"
    />
  );
}

export function EffectPreview({ id }: { id: Effect }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      host = el.closest("label") ?? el.parentElement!,
      c = el.getContext("2d")!;
    c.setTransform(3, 0, 0, 3, 0, 0);
    const draw = createAlbumPreview(c, id);
    let frame = 0,
      start = 0;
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
  }, [id]);
  return (
    <canvas
      width={600}
      height={330}
      className="scenery-art"
      ref={ref}
      aria-hidden="true"
    />
  );
}
