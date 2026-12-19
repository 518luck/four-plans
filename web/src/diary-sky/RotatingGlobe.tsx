import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import moonMap from "../assets/moon-map.jpg";
import solarPhoto from "../assets/sun-171.jpg";
import {
  createGlobeProjection,
  moonTilt,
  shadeGlobe,
  solarMap,
} from "./globeProjection";

export type SurfaceRef = RefObject<HTMLCanvasElement | null>;

export function GlobeSurface({
  canvas,
  solar,
}: {
  canvas: SurfaceRef;
  solar: boolean;
}) {
  return (
    <g transform={`rotate(${solar ? 8 : moonTilt})`}>
      <circle r="25" fill={solar ? "#984628" : "#0d1420"} />
      <foreignObject x="-25" y="-25" width="50" height="50">
        <canvas
          ref={canvas}
          width={160}
          height={160}
          style={{ width: "100%", height: "100%" }}
        />
      </foreignObject>
    </g>
  );
}

type Props =
  | { phase: number; miniSun?: never }
  | { phase?: never; miniSun: SurfaceRef };

export const RotatingGlobe = memo(function RotatingGlobe({
  phase,
  miniSun,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<ImageData | null>(null);

  useLayoutEffect(() => {
    const el = canvas.current!;
    const context = el.getContext("2d")!;
    const disc = surface.current ?? context.createImageData(el.width, el.height);
    shadeGlobe(disc, phase);
    if (surface.current) context.putImageData(disc, 0, 0);
    surface.current = disc;
  }, [phase]);

  useEffect(() => {
    const el = canvas.current!;
    const context = el.getContext("2d")!;
    const copy = miniSun?.current?.getContext("2d");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const image = new Image();
    const disc = surface.current!;
    let project: ReturnType<typeof createGlobeProjection> | undefined;
    let visible = false;
    let elapsed = 0;
    let last = 0;
    let frame = 0;
    function draw(now: number) {
      if (!visible || !project) return;
      if (!reduced.matches) frame = requestAnimationFrame(draw);
      if (last && now - last < 1000 / 30 - 1) return;
      if (last) elapsed += now - last;
      last = now;
      project(elapsed / 40_000);
      context.putImageData(disc, 0, 0);
      copy?.putImageData(disc, 0, 0);
    }
    function sync() {
      cancelAnimationFrame(frame);
      last = 0;
      if (!document.hidden) draw(performance.now());
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    // 表盘上的两处日面共用一帧，滚动到只剩小太阳时也要继续转动。
    observer.observe(miniSun ? el.closest("svg")! : el);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    image.onload = () => {
      const map = document.createElement("canvas");
      map.width = miniSun ? image.naturalWidth : 512;
      map.height = miniSun ? image.naturalHeight : 256;
      const c = map.getContext("2d")!;
      c.drawImage(image, 0, 0, map.width, map.height);
      const texture = c.getImageData(0, 0, map.width, map.height);
      const globe = miniSun
        ? solarMap(texture, c.createImageData(512, 256))
        : texture;
      project = createGlobeProjection(globe, disc);
      sync();
    };
    image.src = miniSun ? solarPhoto : moonMap;
    return () => {
      image.onload = null;
      observer.disconnect();
      cancelAnimationFrame(frame);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [miniSun]);
  return <GlobeSurface canvas={canvas} solar={!!miniSun} />;
});
