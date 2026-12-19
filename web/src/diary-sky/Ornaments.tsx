import { memo } from "react";

export const degrees = Math.PI / 180;
export const round = (n: number) => Math.round(n * 100) / 100;
export const paint = (id: string, name: string) => `url(#${id}-${name})`;

// 将小颗粒按色阶合并到同一条路径，避免每颗星尘都创建一个节点。
export function dustPath(count: number, point: (i: number) => number[]) {
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = point(i);
    return `M${round(x)} ${round(y)}h.01`;
  }).join("");
}

export function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

type Stop = [offset: number, color: string, opacity?: number];

export function stops(...colors: Stop[]) {
  return colors.map(([offset, color, opacity]) => (
    <stop
      key={offset}
      offset={offset}
      stopColor={`var(--dial-${color})`}
      stopOpacity={opacity}
    />
  ));
}

export const SkyPaint = memo(function SkyPaint({
  id,
  night,
}: {
  id: string;
  night: boolean;
}) {
  return (
    <defs>
      <radialGradient id={id + "-halo"}>
        {stops([0, "pale", 0.48], [0.48, "pale", 0.18], [1, "pale", 0])}
      </radialGradient>
      <radialGradient id={id + "-shine"}>
        {stops(
          [0, "high"],
          [0.26, "hot", 0.54],
          [0.61, "hot", 0.16],
          [1, "hot", 0],
        )}
      </radialGradient>
      <radialGradient id={id + "-pearl"} cx=".31" cy=".26" r=".79">
        {stops(
          [0, "high"],
          [0.24, "high"],
          [0.58, "pale"],
          [0.94, "tint"],
          [1, "deep"],
        )}
      </radialGradient>
      <linearGradient id={id + "-enamel"} x2="1" y2="1">
        {stops(
          [0, "high"],
          [0.22, "hot"],
          [0.58, "glow"],
          [0.82, "deep"],
          [1, "pale"],
        )}
      </linearGradient>
      <linearGradient id={id + "-silk"} x2="0" y2="1">
        {stops(
          [0, "tint", 0],
          [0.21, "pale", 0.62],
          [0.42, "tint", 0.51],
          [0.65, "pale", 0.58],
          [0.81, "tint", 0.57],
          [1, "tint", 0],
        )}
      </linearGradient>
      <path
        id={id + "-star"}
        d="M0 -1C.085 -.27 .16 -.09 .78 0C.16 .09 .085 .27 0 1C-.085 .27 -.16 .09 -.78 0C-.16 -.09 -.085 -.27 0 -1Z"
        fill={paint(id, "enamel")}
      />
      {night ? (
        <>
          <linearGradient id={id + "-rim"} x1=".2" x2=".68" y1=".06" y2="1">
            {stops([0, "grain"], [0.31, "hot"], [0.73, "glow"], [1, "deep"])}
          </linearGradient>
          <radialGradient id={id + "-earthlight"} cx=".36" cy=".28" r=".86">
            {stops([0, "grain"], [0.46, "pale"], [1, "glow"])}
          </radialGradient>
          {["blue", "ice", "iris"].map((tone) => (
            <radialGradient key={tone} id={id + "-cloud-" + tone}>
              {stops([0, tone, 0.67], [0.51, tone, 0.24], [1, tone, 0])}
            </radialGradient>
          ))}
        </>
      ) : (
        <>
          <radialGradient id={id + "-sun"} cx=".54" cy=".67" r=".72">
            {stops(
              [0, "high"],
              [0.25, "mist"],
              [0.63, "hot"],
              [0.88, "aura"],
              [1, "glow", 0.9],
            )}
          </radialGradient>
          <linearGradient id={id + "-set"} x1=".49" x2=".51" y1=".015" y2=".36">
            {stops([0, "mist"], [0.24, "aura"], [0.69, "low"], [1, "flame"])}
          </linearGradient>
          <radialGradient id={id + "-ember"} cx=".39" cy=".36" r=".69">
            {stops(
              [0, "high"],
              [0.26, "mist"],
              [0.54, "hot"],
              [0.82, "glow", 0.92],
              [1, "aura"],
            )}
          </radialGradient>
          <linearGradient id={id + "-distance"}>
            {stops(
              [0, "grain"],
              [0.25, "low"],
              [0.51, "hot"],
              [0.84, "hill"],
              [1, "low"],
            )}
          </linearGradient>
          <linearGradient id={id + "-water"}>
            {stops(
              [0, "glow", 0.07],
              [0.18, "hot"],
              [0.42, "glow"],
              [0.68, "hot"],
              [1, "glow", 0.04],
            )}
          </linearGradient>
          <linearGradient id={id + "-beam"}>
            {stops(
              [0, "hot", 0],
              [0.22, "aura", 0.54],
              [0.5, "hot", 0.85],
              [0.78, "aura", 0.54],
              [1, "hot", 0],
            )}
          </linearGradient>
        </>
      )}
    </defs>
  );
});

export function Star({
  id,
  x = 0,
  y = 0,
  size,
}: {
  id: string;
  x?: number;
  y?: number;
  size: number;
}) {
  return (
    <use
      href={`#${id}-star`}
      transform={`translate(${x} ${y}) scale(${size})`}
    />
  );
}

export const Orbit = memo(function Orbit({ id }: { id: string }) {
  return (
    <>
      <circle r="71" fill={paint(id, "halo")} opacity=".54" />
      <g stroke="currentColor" strokeWidth=".63">
        <circle r="66" opacity=".22" />
        <circle r="40" opacity=".45" />
        <circle r="32.6" opacity=".4" />
        <ellipse rx="71" ry="46" transform="rotate(-38)" opacity=".26" />
      </g>
      <g className="diary-orbit">
        <circle
          r="53"
          opacity=".46"
          stroke="currentColor"
          strokeDasharray=".08 6.45"
          strokeWidth="1.25"
        />
        {[
          [53, 65, 1.7],
          [66, -81, 1.98],
        ].map(([x, angle, radius]) => (
          <g key={x} transform={`rotate(${angle}) translate(${x} 0)`}>
            <circle r={2 * radius} fill={paint(id, "halo")} />
            <circle
              r={radius}
              fill={paint(id, "pearl")}
              stroke="currentColor"
              strokeOpacity=".36"
              strokeWidth=".6"
            />
          </g>
        ))}
        <Star id={id} x={50.6} y={-15.8} size={4.38} />
      </g>
    </>
  );
});
