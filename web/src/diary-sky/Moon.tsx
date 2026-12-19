import { memo } from "react";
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

const craters = [
  [8, 12, 4.6],
  [-6, 16, 2.1],
  [12, 3, 2.8],
  [-8, -9, 5],
  [6, -9, 3.6],
  [-3, 4, 2.6],
  [15, -6, 1.1],
  [15, 9, 1.4],
  [1, -13, 1.45],
  [-14, 4, 2.5],
].map(([x, y, r], i) => (
  <g key={i}>
    <circle
      cx={x}
      cy={y}
      r={r}
      fill={i % 2 ? "var(--dial-high)" : "var(--dial-deep)"}
      opacity={i % 2 ? 0.23 : 0.092}
    />
    <path
      d={`M${x - r} ${y}a${r} ${r} 0 0 0 ${r} ${r}`}
      stroke="var(--dial-high)"
      strokeWidth=".45"
      opacity=".34"
    />
  </g>
));

export const Moon = memo(function Moon({
  id,
  phase,
  radius = 23.5,
}: {
  id: string;
  phase: number;
  radius?: number;
}) {
  const main = radius > 10;
  const side = phase > 0.5 ? -1 : 1;
  const tilt = `rotate(${main ? side * 32 : 0}) scale(${side} 1)`;
  const glow = main ? 0.19 + 0.23 * (1 + Math.cos(phase * 2 * Math.PI)) : 0.15;
  const path = litFace(radius, phase);
  return (
    <>
      <circle r={radius} fill="var(--workspace-background)" />
      <circle r={radius} fill={paint(id, "earthlight")} opacity={glow} />
      {main && (
        <>
          <clipPath id={id + "-lit"}>
            <path transform={tilt} d={path} />
          </clipPath>
          <g opacity={glow * 0.72}>{craters}</g>
          <Star id={id} x={-10.5} y={-4.5} size={3.65} />
          <Star id={id} x={-14} y={-10.8} size={1.86} />
          <path
            d="M-16 10A18.7 18.7 0 0 0 9 16"
            stroke="var(--dial-high)"
            strokeWidth=".55"
            opacity=".67"
          />
          <circle
            r={radius + 2.2}
            stroke="var(--dial-pale)"
            opacity=".34"
            strokeWidth=".56"
          />
        </>
      )}
      {phase > 0 &&
        (main ? (
          <g clipPath={paint(id, "lit")}>
            <circle r={radius} fill={paint(id, "rim")} />
            {craters}
          </g>
        ) : (
          <path transform={tilt} d={path} fill={paint(id, "rim")} />
        ))}
      <circle
        r={radius}
        stroke="currentColor"
        strokeWidth=".65"
        opacity=".59"
      />
      {main && (
        <>
          <Star id={id} x={18} y={-16.5} size={4.1} />
          <Star id={id} x={-17} y={16.5} size={2.9} />
        </>
      )}
    </>
  );
});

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
