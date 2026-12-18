import { memo } from "react";

export default memo(function WatchMovement({
  desktop,
  radius,
  slots,
}: {
  desktop: boolean;
  radius: number;
  slots: number;
}) {
  const center = desktop ? -850 : 0;
  const tip = center + radius;
  const size = desktop ? 1 : 1.6;
  return (
    <svg
      className="watch-movement"
      viewBox={desktop ? "0 -314 132 628" : "0 -314 330 628"}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <g transform={`translate(${center} 0)`}>
        <circle r={radius} stroke="var(--border)" />
        <g className="watch-track">
          {[1, 5].map((density) => {
            const r = radius - (density === 1 ? 9 : 6) * size;
            const width = (density === 1 ? 2 : 1) * size;
            const pitch = (2 * Math.PI * r) / (slots * density);
            return (
              <circle
                key={density}
                r={r}
                strokeWidth={(density === 1 ? 12 : 6) * size}
                strokeDasharray={`${width} ${pitch - width}`}
                strokeDashoffset={width / 2}
                opacity={density === 1 ? 1 : 0.55}
              />
            );
          })}
        </g>
      </g>
      <g
        transform={`translate(${tip} 0) scale(${size})`}
        stroke="var(--dial-ink)"
        strokeWidth="2"
      >
        <path d="M-14 0H6 M-17 0l5 -3 5 3 -5 3Z" fill="var(--dial-ink)" />
      </g>
    </svg>
  );
});
