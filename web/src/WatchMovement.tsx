import { memo, useId } from "react";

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

export default memo(function WatchMovement() {
  const id = useId();
  const metal = (name: string) => `url(#${id}-${name})`;
  const brass = metal("brass");
  const steel = metal("steel");
  const graphite = metal("graphite");
  return (
    <svg className="watch-movement" viewBox="0 -314 330 628" aria-hidden="true">
      <defs>
        {[
          ["brass", "#815029", "#ffdfa0", "#b67c3d", "#ffedb5", "#805027"],
          ["steel", "#60656a", "#f6f4e9", "#96999b", "#fbfaf7", "#585b5c"],
          ["graphite", "#121617", "#454847", "#191d20", "#393e40", "#111416"],
        ].map(([name, ...colors]) => (
          <linearGradient key={name} id={id + "-" + name} x2=".7" y2="1">
            {colors.map((color, i) => (
              <stop key={i} offset={i / 4} stopColor={color} />
            ))}
          </linearGradient>
        ))}
        <g id={id + "-screw"}>
          <circle r="9" fill="#161719" stroke={brass} />
          <circle r="6" fill={steel} />
          <path d="M-5 0H5" stroke="#34383b" strokeWidth="2" />
        </g>
      </defs>
      <circle r="308" fill={graphite} stroke={steel} strokeWidth="6" />
      <circle r="300" fill="#171c20" stroke={brass} strokeWidth="3" />
      <circle r="218" fill={graphite} stroke={steel} strokeWidth="4" />
      <circle r="201" fill="#121618" stroke={brass} strokeWidth="2" />
      <circle
        r="194"
        fill="none"
        stroke="#57554c"
        strokeWidth="9"
        strokeDasharray="3 4"
      />
      <g className="watch-track">
        {Array.from({ length: 240 }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${i * 1.5})`}
            d={
              i % 20 === 0
                ? "M271 0H295"
                : i % 5 === 0
                  ? "M281 0H295"
                  : "M289 0H295"
            }
            stroke={i % 5 === 0 ? "#eed3a3" : "#a8a8a2"}
            strokeWidth={i % 20 === 0 ? 3 : 1.25}
          />
        ))}
        <circle r="227" fill="none" stroke="#82755d" strokeDasharray="1 5" />
      </g>
      {[0, 30, 60, 90, -30, -60, -90].map((a) => (
        <use
          key={a}
          href={"#" + id + "-screw"}
          transform={`rotate(${a}) translate(209 0) scale(.72) rotate(45)`}
        />
      ))}
      {[
        [0, 0, 60],
        [94, -82, 24],
        [40, -131, 25],
        [102, 72, 24],
        [46, 128, 29],
        [153, -29, 28],
        [151, 33, 14],
      ].map(([x, y, n], i) => {
        const r = n * 1.5;
        const finish = i % 2 === 0 ? brass : steel;
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <g
              className="watch-gear"
              style={{
                rotate: `calc(var(--turn) * ${(i % 2 ? -60 : 60) / n})`,
              }}
            >
              <path
                d={gearPath(n)}
                fill={finish}
                stroke="#0c0e10"
                strokeWidth="1"
              />
              <circle
                r={r * 0.77}
                fill="#1b1e20"
                stroke="#755b37"
                strokeWidth="2"
              />
              <circle r={r * 0.91} fill="none" stroke="#191a19" opacity=".55" />
              {Array.from({ length: 6 }, (_, j) => (
                <rect
                  key={j}
                  transform={`rotate(${j * 60})`}
                  y={-r * 0.065}
                  width={r * 0.8}
                  height={r * 0.13}
                  fill={finish}
                />
              ))}
              <circle r={r * 0.36} fill={finish} />
              <use href={"#" + id + "-screw"} />
            </g>
          </g>
        );
      })}
      {[-1, 1].map((sign) => (
        <g key={sign} transform={`scale(1 ${sign})`}>
          <path
            d="M-8 174Q35 171 50 150L92 101Q99 92 109 100L131 124Q104 156 48 176L-8 193Z"
            fill={graphite}
            stroke={steel}
            strokeWidth="2"
          />
          <use href={"#" + id + "-screw"} x="102" y="120" />
          <use href={"#" + id + "-screw"} x="22" y="177" />
        </g>
      ))}
      <path
        d="M-2 -45H151L183 -19V19L151 45H-2"
        fill={graphite}
        stroke={brass}
        strokeWidth="3"
      />
      <path
        d="M195 0L217 -7V7Z M273 0L322 -9V9Z"
        fill="#ef6938"
        stroke="#f5ad7c"
      />
    </svg>
  );
});
