import { memo } from "react";

function gearPath(teeth: number) {
  // 圆周上的齿距保持一致，齿数随节圆半径变化。
  const points = [];
  for (let i = 0; i < teeth; i++) {
    for (const [offset, depth] of [
      [0, -2],
      [0.18, 2],
      [0.49, 2],
      [0.67, -2],
    ]) {
      const angle = ((i + offset) * 2 * Math.PI) / teeth;
      const radius = teeth * 1.5 + depth;
      points.push(
        [radius * Math.cos(angle), radius * Math.sin(angle)].join(","),
      );
    }
  }
  return "M" + points.join("L") + "Z";
}

// 同齿距的三个轮组，轴距为相邻节圆半径之和。
const train = [
  { x: 58, y: 126, teeth: 36, direction: 1 },
  { x: 131, y: 73, teeth: 24, direction: -1 },
  { x: 134, y: 127, teeth: 12, direction: 1 },
];

export default memo(function WatchMovement() {
  return (
    <svg
      className="watch-movement"
      viewBox="0 -314 330 628"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <circle r="306" stroke="var(--border)" />
      <circle r="215" stroke="var(--border)" />
      <circle r="205" strokeDasharray="1 5" strokeWidth="2" opacity=".45" />
      <g className="watch-track">
        {Array.from({ length: 120 }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${i * 3})`}
            d={
              i % 10 === 0
                ? "M273 0H298"
                : i % 5 === 0
                  ? "M282 0H298"
                  : "M290 0H298"
            }
            strokeWidth={i % 10 === 0 ? 2.5 : 1.4}
            opacity={i % 10 === 0 ? 1 : 0.45}
          />
        ))}
      </g>
      {[-1, 1].map((side) => (
        <g className="watch-train" key={side} transform={`scale(1 ${side})`}>
          {train.map(({ x, y, teeth, direction }) => {
            const r = teeth * 1.5;
            return (
              <g key={teeth} transform={`translate(${x} ${y})`}>
                <g
                  className="watch-gear"
                  style={{
                    rotate: `calc(var(--turn) * ${(side * direction * train[0].teeth) / teeth})`,
                  }}
                >
                  <path
                    d={gearPath(teeth)}
                    strokeWidth="1.4"
                    strokeLinejoin="round"
                  />
                  <circle r={r - 6} />
                  {teeth > 12 && (
                    <circle r={r * 0.74} strokeWidth="2" opacity=".45" />
                  )}
                  {Array.from({ length: 6 }, (_, i) => (
                    <path
                      key={i}
                      transform={`rotate(${i * 60})`}
                      d={`M${r * 0.23} -1.5 L${r - 6} -3 M${r * 0.23} 1.5 L${r - 6} 3`}
                    />
                  ))}
                  <circle r={r * 0.23} strokeWidth="1.5" />
                  <circle r={r * 0.1} />
                </g>
                <circle r="1.5" fill="currentColor" />
              </g>
            );
          })}
        </g>
      ))}
      <g stroke="var(--dial-ink)" strokeWidth="2">
        <path d="M180 0H212 M290 0H323" />
        <circle cx="176" r="4" />
        <path d="M275 0l8 -5 8 5 -8 5Z" fill="var(--dial-ink)" />
      </g>
    </svg>
  );
});
