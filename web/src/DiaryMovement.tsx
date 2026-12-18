import { memo } from "react";

// 同一模数的轮齿，转速与节圆半径成反比。
function Wheel({
  x,
  y,
  r,
  reverse = false,
  metal,
}: {
  x: number;
  y: number;
  r: number;
  reverse?: boolean;
  metal: string;
}) {
  const spokes = r < 15 ? 5 : 6;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g style={{ rotate: `calc(var(--turn) * ${(reverse ? -42 : 42) / r})` }}>
        <circle
          r={r}
          stroke={metal}
          strokeWidth="2.8"
          strokeDasharray={Math.PI / 2}
        />
        <circle r={r - 1.8} stroke={metal} strokeWidth="2" />
        <circle
          r={r - 3.5}
          stroke="var(--workspace-background)"
          strokeWidth=".8"
        />
        {Array.from({ length: spokes }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${(360 * i) / spokes})`}
            d={`M2 -1.6 L${r - 2} -.85 V.85 L2 1.6Z`}
            fill={metal}
          />
        ))}
      </g>
      <circle r="4" fill={metal} />
      <circle
        r="2"
        fill="var(--workspace-background)"
        stroke="var(--muted)"
        strokeWidth=".6"
      />
    </g>
  );
}

function Screw({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle
        r="4"
        fill="var(--workspace-background)"
        stroke="var(--muted)"
        strokeWidth=".7"
      />
      <circle r="2.8" fill="var(--muted)" />
      <path
        d="M-2 1.3L2 -1.3"
        stroke="var(--workspace-background)"
        strokeWidth="1.3"
      />
    </g>
  );
}

function Pivot() {
  return (
    <>
      <circle r="7" fill="var(--workspace-background)" stroke="var(--muted)" />
      <circle
        r="5.3"
        fill="var(--workspace-background)"
        stroke="var(--muted)"
        strokeWidth="1.6"
      />
      <circle r="3" fill="var(--muted)" stroke="var(--workspace-background)" />
    </>
  );
}

type Metals = { accent: string; metal: string };

function Balance({ accent, metal }: Metals) {
  return (
    <>
      <circle
        r="40"
        fill="var(--workspace-background)"
        stroke={metal}
        strokeWidth="3"
      />
      <circle r="36" stroke="var(--muted)" strokeDasharray="1 3" />
      <g className="watch-balance">
        <circle r="32" stroke={accent} strokeWidth="4.5" />
        <circle r="29" stroke="var(--muted)" strokeWidth=".8" />
        {Array.from({ length: 12 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 30})`}>
            <rect
              x="-2"
              y="-35"
              width="4"
              height="6"
              rx=".8"
              fill={accent}
              stroke="var(--workspace-background)"
              strokeWidth=".6"
            />
            {i % 4 === 0 && <path d="M-4 0L-1.4 -30H1.4L4 0Z" fill={accent} />}
          </g>
        ))}
      </g>
      <path
        className="watch-spring"
        stroke="var(--muted)"
        strokeWidth="1.25"
        d="M0 0a4 4 0 1 1-8 0a8 8 0 1 1 16 0a12 12 0 1 1-24 0a16 16 0 1 1 32 0a20 20 0 1 1-40 0a24 24 0 0 1 24-24"
      />
      <path
        d="M-36 17Q-27 11 -7 -4L3 -7L33 -23L37 -15L7 3L1 8L-32 24Z"
        fill={metal}
        stroke="var(--workspace-background)"
        strokeWidth="1.3"
      />
      <path
        d="M-30 18L-9 6M10 -6L31 -18"
        stroke="var(--workspace-background)"
        strokeWidth="2.5"
      />
      <Screw x={-33} y={20} />
      <Screw x={34} y={-19} />
      <Pivot />
    </>
  );
}

function Rotor({ accent, metal }: Metals) {
  return (
    <>
      <circle
        r="39"
        fill="var(--workspace-background)"
        stroke={metal}
        strokeWidth="3"
      />
      <circle
        r="35"
        stroke="var(--muted)"
        strokeWidth="2"
        strokeDasharray="1 2"
      />
      <Wheel x={-13} y={-9} r={16} metal={accent} />
      <Wheel x={13} y={-5} r={10} metal={metal} reverse />
      <Wheel x={6} y={17} r={13} metal={accent} />
      <g style={{ rotate: "calc(var(--turn) * -1.5)" }}>
        <path
          d="M-36 0A36 36 0 0 0 36 0H24A24 24 0 0 1-24 0Z"
          fill={accent}
          stroke="var(--workspace-background)"
        />
        <path
          d="M-32 0A32 32 0 0 0 32 0"
          stroke="var(--workspace-background)"
          strokeDasharray="1 2"
          strokeWidth="4"
        />
        <path
          d="M-29 -2L-24 -5L-8 -3Q0 -14 8 -3L24 -5L29 -2L25 4L9 4L4 24H-4L-9 4L-25 4Z"
          fill={metal}
          stroke="var(--workspace-background)"
        />
        <path
          d="M0 10V21M-22 0H-10M10 0H22"
          stroke="var(--workspace-background)"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
      <Pivot />
    </>
  );
}

// 日盘随当前日期连续转动，整套机芯共用它的转角。
export default memo(function DiaryMovement({ desktop }: { desktop: boolean }) {
  const metal = "var(--muted)";
  const accent = "var(--accent)";
  const bridge =
    "M42 -278L136 -243Q174 -158 141 -70L74 -43L16 23L78 74L136 49M16 23Q-7 158 21 238L107 282";
  return (
    <svg
      preserveAspectRatio="xMinYMid slice"
      className="diary-movement"
      aria-hidden="true"
      fill="none"
      viewBox={desktop ? "0 -314 192 628" : "-48 -264 278 528"}
    >
      <g stroke={metal}>
        <path
          d="M-8 -300Q212 -235 159 -107T167 125Q214 266 22 320"
          strokeWidth="8"
        />
        <circle cx="66" cy="-154" r="96" strokeWidth="2" />
        <circle
          cx="66"
          cy="-154"
          r="91"
          strokeWidth="4"
          strokeDasharray="1 4"
        />
        <circle cx="107" cy="165" r="95" strokeWidth="2" />
        <circle
          cx="107"
          cy="165"
          r="90"
          strokeWidth="6"
          strokeDasharray="1 5"
        />
      </g>
      <Wheel x={42} y={-278} r={58} metal={metal} />
      <Wheel x={136} y={-243} r={42} metal={accent} reverse />
      <Wheel x={141} y={-70} r={35} metal={accent} />
      <Wheel x={74} y={-43} r={37} metal={metal} reverse />
      <Wheel x={16} y={23} r={51} metal={accent} />
      <Wheel x={78} y={74} r={29} metal={metal} reverse />
      <Wheel x={136} y={49} r={34} metal={metal} />
      <Wheel x={21} y={238} r={43} metal={accent} />
      <Wheel x={107} y={282} r={54} metal={metal} reverse />
      <path d={bridge} stroke={metal} strokeWidth="10" strokeLinejoin="round" />
      <path
        d={bridge}
        stroke="var(--workspace-background)"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <Screw x={136} y={-243} />
      <Screw x={141} y={-70} />
      <Screw x={74} y={-43} />
      <Screw x={16} y={23} />
      <Screw x={78} y={74} />
      <Screw x={136} y={49} />
      <Screw x={21} y={238} />
      <g transform="translate(66 -154) scale(1.92)">
        <Balance accent={accent} metal={metal} />
      </g>
      <g transform="translate(107 165) scale(1.94)">
        <Rotor accent={accent} metal={metal} />
      </g>
    </svg>
  );
});
