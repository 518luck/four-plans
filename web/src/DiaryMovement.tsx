import { useId } from "react";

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

// 以表盘圆心为原点，机芯只通过各自的环形窗口露出。
export default function DiaryMovement({
  radius,
  desktop,
  byDay,
}: {
  radius: number;
  desktop: boolean;
  byDay: boolean;
}) {
  const id = useId();
  const width = desktop ? 58 : 91;
  const scale = desktop ? 1 : 1.15;
  const direction = byDay ? 1 : -1;
  const metal = "var(--muted)";
  const accent = "var(--accent)";
  const angle = desktop ? 8.5 : 39;
  return (
    <g stroke="none" fill="none" pointerEvents="none">
      <defs>
        <linearGradient
          id={id + "-fade"}
          gradientUnits="userSpaceOnUse"
          x2="0"
          y1="-314"
          y2="314"
        >
          <stop stopColor="white" stopOpacity=".19" />
          <stop offset=".37" stopColor="white" stopOpacity=".19" />
          <stop offset=".44" stopColor="white" stopOpacity="0" />
          <stop offset=".56" stopColor="white" stopOpacity="0" />
          <stop offset=".63" stopColor="white" stopOpacity=".19" />
          <stop offset="1" stopColor="white" stopOpacity=".19" />
        </linearGradient>
        <mask
          id={id}
          maskUnits="userSpaceOnUse"
          x={radius - 330}
          y="-314"
          width="330"
          height="628"
        >
          <circle
            r={radius - width / 2}
            stroke={`url(#${id}-fade)`}
            strokeWidth={width - 6}
          />
        </mask>
      </defs>
      <g mask={`url(#${id})`}>
        <circle r={radius - width + 5} stroke={metal} strokeWidth="1.5" />
        <g
          transform={`rotate(${direction * angle}) translate(${radius - (byDay ? 10 : width - 10)} 0) scale(${direction * scale})`}
        >
          <Wheel x={-30} y={-44} r={14} metal={metal} reverse />
          <Wheel x={-9} y={-74} r={23} metal={accent} />
          <Wheel x={-27} y={47} r={16} metal={metal} reverse />
          <Wheel x={-12} y={84} r={24} metal={accent} />
          <path
            d="M-30 -44L-9 -74M-27 47L-12 84"
            stroke={metal}
            strokeWidth="5"
          />
          <Screw x={-30} y={-44} />
          <Screw x={-27} y={47} />
          {byDay ? (
            <Rotor accent={accent} metal={metal} />
          ) : (
            <Balance accent={accent} metal={metal} />
          )}
        </g>
      </g>
    </g>
  );
}
