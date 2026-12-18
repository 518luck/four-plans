import { memo, useId } from "react";
import DiaryMovement from "./DiaryMovement";

export default memo(function WatchMovement({
  desktop,
  radius,
  slots,
  byDay,
}: {
  desktop: boolean;
  radius: number;
  slots: number;
  byDay: boolean;
}) {
  const center = desktop ? -850 : 0;
  const tip = center + radius;
  const size = desktop ? 1 : 1.6;
  const id = useId();
  const pointer = `url(#${id})`;
  return (
    <svg
      className="watch-movement"
      viewBox={desktop ? "-30 -314 162 628" : "0 -314 330 628"}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <defs>
        <linearGradient id={id} x2="40%" y2="100%">
          <stop stopColor="var(--pointer-shadow)" />
          <stop offset=".36" stopColor="var(--pointer-light)" />
          <stop offset=".68" stopColor="var(--pointer)" />
          <stop offset="1" stopColor="var(--pointer-shadow)" />
        </linearGradient>
      </defs>
      <g transform={`translate(${center} 0)`}>
        <DiaryMovement desktop={desktop} radius={radius} byDay={byDay} />
        <circle r={radius} stroke="var(--border)" />
        <circle
          r={radius + 1.5 * size}
          opacity=".45"
          strokeWidth={size * 0.7}
        />
        <g className="watch-track">
          {[
            { density: 1, inset: 10, length: 11, thickness: 2.4 },
            { density: 5, inset: 7, length: 5, thickness: 1 },
            { density: 10, inset: 2, length: 2, thickness: 1.8 },
          ].map(({ density, inset, length, thickness }) => {
            const r = radius - inset * size;
            const width = thickness * size;
            const pitch = (2 * Math.PI * r) / (slots * density);
            return (
              <circle
                key={density}
                r={r}
                strokeWidth={length * size}
                strokeDasharray={`${width} ${pitch - width}`}
                strokeDashoffset={width / 2}
                opacity={density === 1 ? 1 : 0.7}
              />
            );
          })}
        </g>
      </g>
      <g transform={`translate(${tip} 0) scale(${size})`}>
        <path
          d="M-16 0L-6 -5H1V5H-6Z"
          fill={pointer}
          stroke="var(--pointer-shadow)"
          strokeWidth=".7"
        />
        <path d="M-15 0H-5L-6 4Z" fill="var(--pointer-shadow)" stroke="none" />
        <circle
          cx="-3"
          r="3.3"
          stroke="var(--pointer-light)"
          fill="var(--workspace-background)"
        />
        <circle cx="-3" r="1.25" fill="var(--pointer)" stroke="none" />
      </g>
    </svg>
  );
});
