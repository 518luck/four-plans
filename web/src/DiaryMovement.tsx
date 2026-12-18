import { memo, useId } from "react";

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
        <circle r={r - 3.5} stroke="#36291d" strokeWidth=".8" />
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
      <circle r="2" fill="#182027" stroke="#d6c4a1" strokeWidth=".6" />
    </g>
  );
}

function Screw({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="4" fill="#12191e" stroke="#c0c8c7" strokeWidth=".7" />
      <circle r="2.8" fill="#7895aa" stroke="#24394d" />
      <path d="M-2 1.3L2 -1.3" stroke="#101722" strokeWidth="1.3" />
    </g>
  );
}

function Pivot() {
  return (
    <>
      <circle r="7" fill="#25272b" stroke="#d3dbda" />
      <circle r="5.3" fill="#572135" stroke="#c7a16a" strokeWidth="1.6" />
      <circle r="3" fill="#ab3359" stroke="#421829" />
      <circle cx="-1" cy="-1" r="1.1" fill="#ffdcdc" />
    </>
  );
}

type Metals = { gold: string; steel: string };

function Balance({ gold, steel }: Metals) {
  return (
    <>
      <circle r="40" fill="#141b20" stroke={steel} strokeWidth="3" />
      <circle r="36" stroke="#8e7959" strokeDasharray="1 3" />
      <g className="watch-balance">
        <circle r="32" stroke={gold} strokeWidth="4.5" />
        <circle r="29" stroke="#fde2a8" strokeWidth=".8" />
        {Array.from({ length: 12 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 30})`}>
            <rect
              x="-2"
              y="-35"
              width="4"
              height="6"
              rx=".8"
              fill={gold}
              stroke="#5f4422"
              strokeWidth=".6"
            />
            {i % 4 === 0 && <path d="M-4 0L-1.4 -30H1.4L4 0Z" fill={gold} />}
          </g>
        ))}
      </g>
      <path
        className="watch-spring"
        stroke="#89a5bb"
        strokeWidth="1.25"
        d="M0 0a4 4 0 1 1-8 0a8 8 0 1 1 16 0a12 12 0 1 1-24 0a16 16 0 1 1 32 0a20 20 0 1 1-40 0a24 24 0 0 1 24-24"
      />
      <path
        d="M-36 17Q-27 11 -7 -4L3 -7L33 -23L37 -15L7 3L1 8L-32 24Z"
        fill={steel}
        stroke="#131d23"
        strokeWidth="1.3"
      />
      <path d="M-30 18L-9 6M10 -6L31 -18" stroke="#374552" strokeWidth="2.5" />
      <Screw x={-33} y={20} />
      <Screw x={34} y={-19} />
      <Pivot />
    </>
  );
}

function Rotor({ gold, steel }: Metals) {
  return (
    <>
      <circle r="39" fill="#182127" stroke={steel} strokeWidth="3" />
      <circle r="35" stroke="#99835f" strokeWidth="2" strokeDasharray="1 2" />
      <Wheel x={-13} y={-9} r={16} metal={gold} />
      <Wheel x={13} y={-5} r={10} metal={steel} reverse />
      <Wheel x={6} y={17} r={13} metal={gold} />
      <g style={{ rotate: "calc(var(--turn) * -1.5)" }}>
        <path
          d="M-36 0A36 36 0 0 0 36 0H24A24 24 0 0 1-24 0Z"
          fill={gold}
          stroke="#594124"
        />
        <path
          d="M-32 0A32 32 0 0 0 32 0"
          stroke="#5f4424"
          strokeDasharray="1 2"
          strokeWidth="4"
        />
        <path
          d="M-29 -2L-24 -5L-8 -3Q0 -14 8 -3L24 -5L29 -2L25 4L9 4L4 24H-4L-9 4L-25 4Z"
          fill={steel}
          stroke="#20282f"
        />
        <path
          d="M0 10V21M-22 0H-10M10 0H22"
          stroke="#313d47"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
      <Pivot />
    </>
  );
}

export default memo(function DiaryMovement({ desktop }: { desktop: boolean }) {
  const id = useId();
  const gold = `url(#${id}-gold)`;
  const steel = `url(#${id}-steel)`;
  return (
    <g stroke="none" fill="none">
      <defs>
        <linearGradient id={id + "-gold"} x2="65%" y2="100%">
          <stop stopColor="#94602c" />
          <stop offset=".32" stopColor="#ffe2a0" />
          <stop offset=".54" stopColor="#b67b38" />
          <stop offset=".85" stopColor="#f1c377" />
          <stop offset="1" stopColor="#88572c" />
        </linearGradient>
        <linearGradient id={id + "-steel"} x2="90%" y2="35%">
          <stop stopColor="#45525e" />
          <stop offset=".25" stopColor="#a5b4bc" />
          <stop offset=".46" stopColor="#e0e4e2" />
          <stop offset=".64" stopColor="#82929e" />
          <stop offset="1" stopColor="#465460" />
        </linearGradient>
      </defs>
      {desktop && (
        <g transform="translate(-84 0)">
          <path
            d="M54 -247Q28 -221 14 -156L5 -110L16 -52Q-4 -4 10 43L4 111Q13 176 37 222Q48 239 61 224L74 207Q84 190 68 173L54 149L77 105L55 56Q98 31 73 0L53 -56L75 -113L55 -174Q56 -191 75 -205Q92 -222 71 -246Q64 -255 54 -247Z"
            fill="#202931"
            stroke={steel}
            strokeWidth="2"
          />
          <path
            d="M60 -233Q21 -164 26 -108L32 -58Q7 -4 23 43L19 113L51 208"
            stroke="#10171d"
            strokeWidth="20"
          />
          <path
            d="M62 -236Q26 -177 23 -148M17 119Q27 176 47 208"
            stroke="#9baab5"
            strokeWidth="1.2"
            strokeDasharray="1 3"
          />
          <Wheel x={61} y={-222} r={16} metal={gold} />
          <Wheel x={40} y={-199} r={15} metal={steel} reverse />
          <Wheel x={51} y={-161} r={25} metal={gold} />
          <Wheel x={31} y={-55} r={15} metal={steel} reverse />
          <Wheel x={49} y={-23} r={22} metal={gold} />
          <Wheel x={21} y={0} r={14} metal={steel} reverse />
          <Wheel x={53} y={25} r={27} metal={gold} />
          <Wheel x={29} y={56} r={12} metal={steel} reverse />
          <Wheel x={41} y={160} r={22} metal={gold} />
          <Wheel x={65} y={187} r={14} metal={steel} reverse />
          <Wheel x={45} y={211} r={17} metal={gold} />
          <path
            d="M61 -246Q28 -201 18 -151L27 -133L52 -155L51 -167L29 -155L45 -200L70 -240ZM12 -73L23 -39L45 -19L49 -28L28 -49L23 -79ZM11 12L20 7L52 18L62 26L35 66L24 61L46 29L18 21ZM18 131L29 139L46 160L34 165L44 200L61 182L69 191L44 222L26 175Z"
            stroke="#12191f"
            strokeWidth="1.5"
            fill={steel}
          />
          <path
            d="M61 -228L42 -198M19 -65L25 -48L38 -33M24 15L51 24L35 52M29 159L40 201"
            stroke="#45525b"
            strokeWidth="3"
          />
          <Screw x={63} y={-241} />
          <Screw x={49} y={-161} />
          <Screw x={20} y={-58} />
          <g transform="translate(49 -23) scale(.72)">
            <Pivot />
          </g>
          <g transform="translate(53 25) scale(.82)">
            <Pivot />
          </g>
          <Screw x={30} y={59} />
          <Screw x={41} y={160} />
          <Screw x={45} y={211} />
        </g>
      )}
      <g
        transform={
          desktop ? "translate(-42 -107)" : "translate(84 -82) scale(.64)"
        }
      >
        <Balance gold={gold} steel={steel} />
      </g>
      <g
        transform={
          desktop ? "translate(-42 108)" : "translate(84 82) scale(.64)"
        }
      >
        <Rotor gold={gold} steel={steel} />
      </g>
    </g>
  );
});
