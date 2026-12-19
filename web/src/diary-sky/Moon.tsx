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
