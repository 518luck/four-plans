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
  const spokes = 6;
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

// 发条盒、中心轮、三轮、四轮与擒纵轮依次相接。转角用于日期反馈。
export default memo(function DiaryMovement({ desktop }: { desktop: boolean }) {
  const metal = "var(--muted)";
  const accent = "var(--accent)";
  const bridge = "M70 153Q138 97 89 39L25 -1L73 -29L110 -53";
  return (
    <svg
      className="diary-movement"
      aria-hidden="true"
      fill="none"
      viewBox={desktop ? "0 -314 192 628" : "0 -314 330 628"}
    >
      <g transform={desktop ? undefined : "translate(78 0) scale(.94)"}>
        <g stroke={metal}>
          <path
            d="M-8 -272Q104 -270 131 -187T123 -94Q164 -15 137 61T128 214Q96 268 -8 262"
            strokeWidth="6"
          />
          <circle cx="61" cy="-158" r="86" strokeWidth="2" />
          <circle
            cx="61"
            cy="-158"
            r="81"
            strokeWidth="4"
            strokeDasharray="1 4"
          />
          <circle cx="70" cy="153" r="82" strokeWidth="2" />
        </g>
        <Wheel x={70} y={153} r={72} metal={metal} />
        <g transform="translate(70 153)">
          <circle
            r="65"
            fill="var(--workspace-background)"
            stroke={accent}
            strokeWidth="3"
          />
          <path
            stroke={metal}
            strokeWidth="2"
            d="M0 0a5 5 0 1 1-10 0a10 10 0 1 1 20 0a15 15 0 1 1-30 0a20 20 0 1 1 40 0a25 25 0 1 1-50 0a30 30 0 1 1 60 0a35 35 0 1 1-70 0a40 40 0 1 1 80 0a45 45 0 1 1-90 0a50 50 0 1 1 100 0a55 55 0 1 1-110 0a60 60 0 1 1 120 0"
          />
        </g>
        <Wheel x={89} y={39} r={44} metal={accent} reverse />
        <Wheel x={25} y={-1} r={31} metal={metal} />
        <Wheel x={73} y={-29} r={25} metal={accent} reverse />
        <g transform="translate(110 -53)">
          <g style={{ rotate: "calc(var(--turn) * 42 / 19)" }}>
            <circle r="13" stroke={metal} strokeWidth="2" />
            {Array.from({ length: 15 }, (_, i) => (
              <g key={i} transform={`rotate(${i * 24})`}>
                <path d="M-2 -12L2 -19H4L1 -13Z" fill={accent} />
                {i % 3 === 0 && (
                  <path d="M0 0V-13" stroke={metal} strokeWidth="2" />
                )}
              </g>
            ))}
          </g>
        </g>
        <g transform="translate(61 -158) scale(1.82)">
          <Balance accent={accent} metal={metal} />
        </g>
        <g transform="translate(98 -80)">
          <g className="watch-fork">
            <path
              d="M-20 -19L-10 -14L-9 -24M-10 -14L0 0Q-12 6 -7 23M0 0Q10 -2 24 9"
              stroke={accent}
              strokeWidth="4"
            />
            <path d="M-10 23H-3M20 11L27 7" stroke={metal} strokeWidth="5" />
          </g>
          <Pivot />
        </g>
        <path
          d={bridge}
          stroke={metal}
          strokeWidth="9"
          strokeLinejoin="round"
        />
        <path
          d={bridge}
          stroke="var(--workspace-background)"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <Screw x={89} y={39} />
        <Screw x={25} y={-1} />
        <Screw x={73} y={-29} />
        <Screw x={110} y={-53} />
        <g transform="translate(70 153) scale(1.74)">
          <Rotor accent={accent} metal={metal} />
        </g>
      </g>
    </svg>
  );
});
