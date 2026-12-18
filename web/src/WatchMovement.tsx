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

export default memo(function WatchMovement({ slots }: { slots: number }) {
  const desktop = slots === 36;
  const radius = desktop ? 552 : 306;
  const inner = desktop ? 490 : 215;
  const ticks = desktop ? 6 : 10;
  return (
    <svg
      className="watch-movement"
      viewBox={desktop ? "0 -314 132 628" : "0 -314 330 628"}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <g transform={desktop ? "translate(-430 0)" : undefined}>
        <circle r={radius} stroke="var(--border)" />
        <circle r={inner} stroke="var(--border)" />
        <circle
          r={inner - (desktop ? 5 : 10)}
          strokeDasharray="1 5"
          strokeWidth="2"
          opacity=".45"
        />
        <g className="watch-track">
          {Array.from({ length: slots * ticks }, (_, i) => {
            const major = i % ticks === 0;
            const length = major ? 25 : i % (ticks / 2) === 0 ? 16 : 8;
            return (
              <path
                key={i}
                transform={`rotate(${(i * 360) / (slots * ticks)})`}
                d={`M${radius - (desktop ? 4 : 8)} 0h-${desktop ? length / 2 : length}`}
                strokeWidth={major ? 2.5 : 1.4}
                opacity={major ? 1 : 0.45}
              />
            );
          })}
        </g>
      </g>
      {[-1, 1].map((side) => (
        <g
          key={side}
          transform={
            desktop
              ? `translate(1 ${side * 58}) scale(.29 ${side * 0.29})`
              : `scale(1 ${side})`
          }
        >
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
        {desktop ? (
          <path d="M110 0h21 M107 0l5 -3 5 3 -5 3Z" fill="var(--dial-ink)" />
        ) : (
          <>
            <path d="M180 0H212 M290 0H323" />
            <circle cx="176" r="4" />
            <path d="M275 0l8 -5 8 5 -8 5Z" fill="var(--dial-ink)" />
          </>
        )}
      </g>
    </svg>
  );
});
