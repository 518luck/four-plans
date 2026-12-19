import { memo, type CSSProperties } from "react";
import { dustPath, paint, round, seeded, Star, stops } from "./Ornaments";
import { Rays } from "./Sun";

const planets = [
  { radius: 22, size: 2.02, phase: -83, tone: "pale" },
  { radius: 34, size: 2.99, phase: 77, tone: "low" },
  { radius: 48, size: 3.78, phase: -8, tone: "ocean" },
  { radius: 65.2, size: 4.54, phase: 116, tone: "hot" },
];
const projection = 0.54;

export const SolarSystem = memo(function SolarSystem({ id }: { id: string }) {
  const rng = seeded(731);
  return (
    <>
      <circle r="77" fill={paint(id, "halo")} opacity=".4" />
      <Star id={id} x={18} y={-59.8} size={3.45} />
      <Star id={id} x={-22} y={48.4} size={3.8} />
      <Star id={id} x={33} y={34.8} size={2.78} />
      <path
        d="M5 -67h.01 M37 -37h.01 M28 -20h.01 M-15 31h.01 M28 18h.01 M16 61h.01 M-12 71h.01"
        stroke="currentColor"
        opacity=".52"
        strokeWidth="1.48"
      />
      <g transform="rotate(-62)">
        {planets.map(({ radius }, i) => (
          <ellipse
            key={radius}
            rx={radius}
            ry={round(radius * projection)}
            stroke="currentColor"
            opacity={0.5 - i * 0.044}
            strokeWidth=".7"
          />
        ))}
        {[0.55, 0.88].map((width) => (
          <path
            key={width}
            d={dustPath(74, (i) => {
              const r = 56.8 + (rng() + rng() - 1) * 3.25;
              const angle = i * 2.399 + (rng() - 0.5) * 0.1;
              return [r * Math.cos(angle), r * projection * Math.sin(angle)];
            })}
            stroke="var(--dial-glow)"
            strokeWidth={width}
            opacity=".44"
          />
        ))}
        <circle r="34" fill={paint(id, "shine")} opacity=".72" />
        <Rays radius={9.1} count={40} extent={3.5} />
        <circle
          r="8.55"
          stroke="var(--dial-glow)"
          opacity=".53"
          strokeWidth=".49"
        />
        <circle
          r="7.75"
          fill={paint(id, "ember")}
          stroke="var(--dial-high)"
          strokeWidth=".47"
        />
        <circle r="5.6" fill={paint(id, "shine")} opacity=".63" />
        {planets.map(({ radius, size, phase, tone }, i) => {
          const speed = (34 / radius) ** 1.5;
          const tint = i === 2 ? "ocean" : "tint";
          return (
            <g
              key={radius}
              className="diary-planet"
              style={
                {
                  "--orbit-x": radius + "px",
                  "--orbit-y": radius * projection + "px",
                  "--orbit-phase": phase + "deg",
                  "--orbit-speed": speed,
                  animationDuration: round(360 / (2.63 * speed)) + "s",
                } as CSSProperties
              }
            >
              <radialGradient id={id + "-body-" + i} cx=".09" cy=".4" r=".94">
                {stops(
                  [0, "high"],
                  [0.29, "grain"],
                  [0.55, tone],
                  [0.88, tint],
                  [1, "deep"],
                )}
              </radialGradient>
              <circle
                r={size + 1.05}
                fill="var(--workspace-background)"
                opacity=".94"
              />
              <circle
                r={size}
                fill={paint(id, "body-" + i)}
                stroke={`var(--dial-${tint})`}
                strokeWidth=".44"
              />
              {i === 3 && (
                <path
                  d="M-3.9 -1.42Q-.53 .22 4.1 -1.68 M-3.8 2Q-1 3.32 3.6 2.24"
                  stroke="var(--dial-high)"
                  opacity=".52"
                  strokeWidth=".47"
                />
              )}
              {i === 2 && (
                <path
                  d="M-3.19 -1.6Q-1 -2.16 .25 -1.12T2.8 -1M-2.65 1Q-1.88 1.6 -.12 1.64"
                  stroke="var(--dial-high)"
                  opacity=".65"
                  strokeWidth=".52"
                />
              )}
            </g>
          );
        })}
      </g>
    </>
  );
});
