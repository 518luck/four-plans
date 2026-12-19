import { memo, useEffect, useRef } from "react";
import moonMap from "../assets/moon-map.jpg";
import { createMoonProjection } from "./moonGlobe";
import { paint, round, Star } from "./Ornaments";

// 月面右侧的半圆和明暗交界的半椭圆围出亮面，月亏时翻转到左侧。
function litFace(radius: number, phase: number) {
  const width = round(radius * Math.cos(2 * Math.PI * phase));
  const edge =
    width === 0
      ? `L0 ${-radius}`
      : `A${Math.abs(width)} ${radius} 0 0 ${width < 0 ? 1 : 0} 0 ${-radius}`;
  return `M0 ${-radius}A${radius} ${radius} 0 0 1 0 ${radius}${edge}Z`;
}

const MoonSurface = memo(function MoonSurface() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const context = el.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const image = new Image();
    const disc = context.createImageData(el.width, el.height);
    let project: ReturnType<typeof createMoonProjection> | undefined;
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
    observer.observe(el);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    image.onload = () => {
      const map = document.createElement("canvas");
      map.width = 512;
      map.height = 256;
      const c = map.getContext("2d")!;
      c.drawImage(image, 0, 0, map.width, map.height);
      const texture = c.getImageData(0, 0, map.width, map.height);
      project = createMoonProjection(texture, disc);
      sync();
    };
    image.src = moonMap;
    return () => {
      image.onload = null;
      observer.disconnect();
      cancelAnimationFrame(frame);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return (
    <canvas
      ref={canvas}
      width={160}
      height={160}
      style={{ width: "100%", height: "100%" }}
    />
  );
});

export const Moon = memo(function Moon({
  id,
  phase,
}: {
  id: string;
  phase: number;
}) {
  const radius = 25;
  const side = phase > 0.5 ? -1 : 1;
  // 月相遮罩独立于自转的月面，亮区方向只由所选日期决定。
  return (
    <>
      <radialGradient
        id={id + "-moonlight"}
        gradientUnits="userSpaceOnUse"
        cx="0"
        cy="0"
        r={radius}
      >
        <stop offset=".6" stopColor="white" />
        <stop offset="1" stopColor="#c6c6c6" />
      </radialGradient>
      <mask id={id + "-moon"}>
        <circle r={radius} fill="#474747" />
        {phase > 0 && (
          <path
            transform={`rotate(${side * 32}) scale(${side} 1)`}
            d={litFace(radius, phase)}
            fill={paint(id, "moonlight")}
            style={{ filter: "blur(.65px)" }}
          />
        )}
      </mask>
      <circle r={radius} fill="#0d1420" />
      <g mask={paint(id, "moon")}>
        <foreignObject
          x={-radius}
          y={-radius}
          width={radius * 2}
          height={radius * 2}
          transform="rotate(200)"
        >
          <MoonSurface />
        </foreignObject>
      </g>
    </>
  );
});

export function MoonMarker({
  id,
  phase,
  radius,
}: {
  id: string;
  phase: number;
  radius: number;
}) {
  return (
    <>
      <circle r={radius} fill="var(--workspace-background)" />
      <circle r={radius} fill={paint(id, "earthlight")} opacity=".15" />
      {phase > 0 && (
        <path
          transform={phase > 0.5 ? "scale(-1 1)" : undefined}
          d={litFace(radius, phase)}
          fill={paint(id, "rim")}
        />
      )}
      <circle
        r={radius}
        stroke="currentColor"
        strokeWidth=".65"
        opacity=".59"
      />
    </>
  );
}

export function NorthStar({ id }: { id: string }) {
  return (
    <>
      <path
        d="M-6.6 4.4L0 0L4.5 -5.3L7.1 -.1"
        stroke="currentColor"
        opacity=".55"
        strokeWidth=".65"
      />
      <circle cx="-6.6" cy="4.4" r="1" fill="var(--dial-glow)" />
      <circle cx="7.1" cy="-.1" r=".85" fill="currentColor" />
      <Star id={id} x={4.5} y={-5.3} size={2.75} />
      <circle r="10" fill={paint(id, "shine")} opacity=".65" />
      <Star id={id} size={7.9} />
      <g transform="rotate(45)" opacity=".66">
        <Star id={id} size={3.6} />
      </g>
      <circle r=".85" fill="var(--dial-high)" />
    </>
  );
}
