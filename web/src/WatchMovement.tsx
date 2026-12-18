import { memo, useId } from "react";

function Gear({ small, metal }: { small: boolean; metal: string }) {
  const r = small ? 8 : 16;
  // 两轮齿距一致，小轮半径减半，反向转速加倍。
  const toothWidth = Math.PI * 0.8;
  return (
    <g stroke={metal}>
      <circle r={r + 1} fill="var(--workspace-background)" stroke="none" />
      <g style={{ rotate: `calc(var(--turn) * ${small ? -4 : 2})` }}>
        <circle r={r} strokeWidth="3" strokeDasharray={toothWidth} />
        <circle r={r - 2} strokeWidth="2" />
        {Array.from({ length: small ? 5 : 6 }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${i * (small ? 72 : 60)})`}
            d={`M2 0H${r - 2}`}
            stroke={small ? metal : "var(--brass)"}
            strokeWidth={small ? 1.3 : 1.8}
          />
        ))}
      </g>
      {!small && <circle r="11.5" strokeWidth=".7" opacity=".7" />}
      <circle
        r={small ? 3 : 5}
        fill="var(--workspace-background)"
        strokeWidth="1.6"
      />
      <circle r={small ? 1 : 2.6} fill={metal} stroke="none" />
      {!small && <path d="M-2 1L2 -1" stroke="var(--workspace-background)" />}
    </g>
  );
}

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
  const brass = `url(#${id})`;
  return (
    <svg
      className="watch-movement"
      viewBox={desktop ? "0 -314 132 628" : "0 -314 330 628"}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <defs>
        <linearGradient id={id} x2="40%" y2="100%">
          <stop stopColor="var(--brass-shadow)" />
          <stop offset=".36" stopColor="var(--brass-light)" />
          <stop offset=".68" stopColor="var(--brass)" />
          <stop offset="1" stopColor="var(--brass-shadow)" />
        </linearGradient>
      </defs>
      <g transform={`translate(${center} 0)`}>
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
      {!byDay &&
        [-1, 1].map((side) => (
          <g
            key={side}
            transform={
              desktop
                ? `translate(19 ${side * 216}) scale(.9 ${side * 0.9})`
                : `translate(85 ${side * 65}) scale(1.32 ${side * 1.32})`
            }
          >
            <Gear small={false} metal={brass} />
            <g transform="translate(-10 21.82)">
              <Gear small metal="var(--watch-steel)" />
            </g>
          </g>
        ))}
      <g transform={`translate(${tip} 0) scale(${size})`}>
        <path
          d="M-16 0L-6 -5H1V5H-6Z"
          fill={brass}
          stroke="var(--brass-shadow)"
          strokeWidth=".7"
        />
        <path d="M-15 0H-5L-6 4Z" fill="var(--brass-shadow)" stroke="none" />
        <circle
          cx="-3"
          r="3.3"
          stroke="var(--brass-light)"
          fill="var(--workspace-background)"
        />
        <circle cx="-3" r="1.25" fill="var(--brass)" stroke="none" />
      </g>
    </svg>
  );
});
