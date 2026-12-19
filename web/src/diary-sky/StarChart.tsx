import { memo } from "react";
import { constellations } from "./constellations";
import { dustPath, paint, round, seeded, Star, stops } from "./Ornaments";

// 两臂渐收的旋涡只绘制两种，在星带内按不同的倾角和远近投影。
function Spiral({ id, tone }: { id: string; tone: "iris" | "blue" }) {
  const inverse = tone === "iris";
  const point = (t: number, offset: number) => {
    const radius = 1.28 + 15 * t + offset;
    const angle = (inverse ? -4.91 : 4.62) * Math.log(1 + 3.1 * t) + 0.49;
    return [round(radius * Math.cos(angle)), round(radius * Math.sin(angle))];
  };
  function ribbon(width: number, offset: number) {
    const edge = (k: number, side: number) => {
      const t = k / 50;
      const spread = Math.sin(Math.PI * t) ** 0.72 * (1.62 - 0.99 * t);
      return point(t, spread * (offset + width * side)).join(" ");
    };
    const left = Array.from({ length: 51 }, (_, i) => edge(i, 1));
    const right = Array.from({ length: 51 }, (_, i) => edge(50 - i, -1));
    return "M" + [...left, ...right].join("L") + "Z";
  }
  const rng = seeded(inverse ? 2417 : 3833);
  const grain = dustPath(90, () =>
    point(rng() ** 1.25, (rng() + rng() - 1) * 2.15),
  );
  return (
    <g id={id + "-" + tone}>
      <circle r="19.5" fill={paint(id, "cloud-" + tone)} opacity=".45" />
      <circle r="14" fill={paint(id, "cloud-ice")} opacity=".63" />
      <circle r="9" fill={paint(id, "cloud-blue")} opacity=".73" />
      <g id={id + "-arm-" + tone} fill={`var(--dial-${tone})`}>
        <path d={ribbon(2.31, 0)} opacity=".093" />
        <path d={ribbon(0.91, 0.18)} opacity=".17" />
        <path d={ribbon(0.34, 0.3)} opacity=".44" />
        <path d={ribbon(0.24, -1.46)} fill="var(--dial-ice)" opacity=".73" />
        <path
          d={ribbon(0.15, 0.9)}
          fill="var(--workspace-background)"
          opacity=".87"
        />
        <path
          d={grain}
          fill="none"
          stroke="var(--dial-blue)"
          strokeWidth=".47"
          opacity=".54"
        />
      </g>
      <use href={`#${id}-arm-${tone}`} transform="rotate(180)" />
      <circle r="5.39" fill={paint(id, "shine")} />
      <ellipse rx="3.09" ry="1.8" fill="var(--dial-high)" opacity=".78" />
      <circle r="1.16" fill="var(--dial-high)" />
    </g>
  );
}

const ChartBackground = memo(function ChartBackground({ id }: { id: string }) {
  const rng = seeded(2697);
  const river = (y: number) => 22 * Math.sin((y + 5) / 18.7) - 2 + 0.046 * y;
  return (
    <>
      <defs>
        <linearGradient id={id + "-edge"} x2="0" y2="1">
          {stops(
            [0, "high", 0],
            [0.14, "high"],
            [0.86, "high"],
            [1, "high", 0],
          )}
        </linearGradient>
        <mask
          id={id + "-field"}
          maskUnits="userSpaceOnUse"
          x="-80"
          y="-90"
          width="160"
          height="180"
        >
          <rect
            x="-80"
            y="-90"
            width="160"
            height="180"
            fill={paint(id, "edge")}
          />
        </mask>
        <path
          id={id + "-flare"}
          fill="var(--dial-blue)"
          d="M0 -1.23C.047 -.29 .106 -.104 .94 0C.106 .104 .047 .29 0 1.23C-.047 .29 -.106 .104 -.94 0C-.106 -.104 -.047 -.29 0 -1.23Z"
        />
        <g id={id + "-spark"}>
          <circle r="1.55" fill={paint(id, "cloud-ice")} opacity=".51" />
          <circle r=".54" fill="var(--workspace-background)" opacity=".93" />
          <use href={`#${id}-flare`} />
          <use
            href={`#${id}-flare`}
            transform="rotate(45) scale(.51)"
            opacity=".53"
          />
          <circle r=".08" fill="var(--dial-high)" />
        </g>
        <Spiral id={id} tone="iris" />
        <Spiral id={id} tone="blue" />
      </defs>
      <g mask={paint(id, "field")} opacity=".85">
        {Array.from({ length: 34 }, (_, i) => {
          const y = -76 + i * 4.6;
          return (
            <ellipse
              key={i}
              cx={round(river(y) + 10 * (rng() - 0.5))}
              cy={y}
              rx={round(8 + rng() * 10)}
              ry={round(9 + rng() * 8)}
              fill={paint(
                id,
                i % 4 === 0
                  ? "cloud-iris"
                  : i % 3 === 0
                    ? "cloud-blue"
                    : "cloud-ice",
              )}
              opacity={round(
                Math.sin((i * Math.PI) / 33) * (0.09 + rng() * 0.16),
              )}
            />
          );
        })}
        <path
          d="M36 -72C-8 -51 -35 -32 -13 -12S27 23 11 44S-30 71 -52 67 M45 -68C-25 -53 -19 -18 6 0S36 28 18 46S-32 77 -40 74"
          strokeWidth=".45"
          stroke={paint(id, "silk")}
          opacity=".65"
        />
        {["blue", "glow", "iris", "blue"].map((tone, i) => (
          <path
            key={i}
            d={dustPath(115, (j) => {
              const y = rng() * 163 - 81.5;
              const x =
                j < 90
                  ? river(y) +
                    (rng() + rng() + rng() - 1.5) * (j < 45 ? 10 : 29)
                  : rng() * 94 - 47;
              return [x, y];
            })}
            stroke={`var(--dial-${tone})`}
            strokeWidth={0.48 + i * 0.26}
            opacity={0.54 - i * 0.064}
          />
        ))}
        {[
          [-29, -45, 2.3],
          [18, -44, 2.3],
          [27, -5, 2.72],
          [-20, 6, 2.2],
          [4, 36, 1.7],
          [25, 52, 1.96],
          [-4, 74, 1.66],
        ].map(([x, y, size]) => (
          <Star key={y} id={id} x={x} y={y} size={size} />
        ))}
      </g>
    </>
  );
});

const StarGroup = memo(function StarGroup({
  id,
  index,
}: {
  id: string;
  index: number;
}) {
  const { x, y, alpha, stars, links, galaxy } = constellations[index];
  const [gx, gy, angle, scale, ratio, opacity] = galaxy;
  const path = links
    .map((n, i) =>
      n === null
        ? ""
        : `${!i || links[i - 1] === null ? "M" : "L"}${stars[n][0]} ${stars[n][1]}`,
    )
    .join("");
  return (
    <>
      <g transform={`translate(${gx} ${gy})`} opacity={opacity}>
        <g
          transform={`rotate(${angle}) scale(${scale} ${round(scale * ratio)})`}
        >
          <use href={`#${id}-${index % 2 ? "blue" : "iris"}`} />
          {ratio < 0.46 && (
            <path
              d="M-17 .35Q0 -.6 17 .11"
              stroke="var(--dial-high)"
              opacity=".6"
              strokeWidth=".57"
            />
          )}
        </g>
        <Star id={id} size={scale * 2.61} />
        <Star id={id} x={7.92 * scale} y={-1.78 * scale} size={scale * 1.53} />
      </g>
      <g transform={`translate(${x} ${y})`} opacity={alpha}>
        <path
          d={path}
          stroke="var(--workspace-background)"
          strokeWidth="1.32"
          opacity=".74"
        />
        <path
          d={path}
          stroke="var(--dial-blue)"
          strokeWidth=".63"
          opacity=".75"
        />
        {stars.map(([cx, cy, size], i) =>
          size < 2.8 ? (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={round(size * 0.39)}
              fill="var(--dial-blue)"
            />
          ) : (
            <use
              key={i}
              href={`#${id}-spark`}
              transform={`translate(${cx} ${cy}) scale(${size})`}
              className="diary-twinkle"
              style={{ animationDelay: `-${round(i * 0.74 + index * 1.63)}s` }}
            />
          ),
        )}
      </g>
    </>
  );
});

export const StarChart = memo(function StarChart({
  id,
  month,
}: {
  id: string;
  month: number;
}) {
  // 显示四组，首尾各预留一组从遮罩外滑入。按星群标识复用节点，十二月也能连续过渡到一月。
  const band = Array.from(
    { length: 6 },
    (_, i) => (month + i) % constellations.length,
  );
  return (
    <>
      <desc id={id + "-chart"}>
        {band
          .slice(1, -1)
          .map((index) => constellations[index].name)
          .join("、")}
      </desc>
      <ChartBackground id={id} />
      <g mask={paint(id, "field")}>
        {band.map((index, i) => {
          const name = constellations[index].name;
          return (
            <g
              key={name}
              className="diary-star-group"
              style={{ transform: `translateY(${(i - 2.5) * 42}px)` }}
            >
              <StarGroup id={id} index={index} />
            </g>
          );
        })}
      </g>
    </>
  );
});
