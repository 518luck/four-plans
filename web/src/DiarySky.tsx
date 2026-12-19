import { memo, useId } from "react";

function Star({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${size})`}
      d="M0 -1Q.1 -.12 .8 0Q.1 .12 0 1Q-.1 .12 -.8 0Q-.1 -.12 0 -1Z"
      fill="currentColor"
    />
  );
}

function Moon({ fill }: { fill: string }) {
  return (
    <>
      <path
        d="M4 -25.7A26 26 0 1 0 21.7 14.35C6 20.4 -11.5 9.5 -11.5 -7.3C-11.5 -15.6 -5.7 -22.1 4 -25.7Z"
        fill={fill}
        stroke="currentColor"
        strokeWidth=".65"
        strokeLinejoin="round"
      />
      <g fill="var(--dial-shadow)" opacity=".24">
        <circle cx="-18" cy="5" r="2.9" />
        <circle cx="-13" cy="11" r="1.3" />
        <circle cx="-5" cy="20" r="2" />
      </g>
      <Star x={8} y={-5} size={7} />
      <Star x={22} y={-17} size={3.5} />
      <Star x={19} y={5} size={2.5} />
    </>
  );
}

function Sun({ fill }: { fill: string }) {
  return (
    <>
      <circle r="18.5" fill={fill} />
      <circle r="21.5" stroke="currentColor" opacity=".36" />
      <g className="diary-orbit" stroke="currentColor" strokeLinecap="round">
        {Array.from({ length: 16 }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${i * 22.5})`}
            d={i % 2 ? "M25 0h3" : "M25 0h7"}
            strokeWidth={i % 2 ? 1.4 : 1.9}
            opacity={i % 2 ? 0.6 : 0.85}
          />
        ))}
      </g>
    </>
  );
}

// 两处星轨随拨盘转动，月牙和星芒保持正向。
function Orbit({ reverse = false }: { reverse?: boolean }) {
  return (
    <g className={reverse ? "diary-orbit reverse" : "diary-orbit"}>
      <g stroke="currentColor" strokeWidth=".8">
        <circle r="47" opacity=".4" />
        <circle r="68" opacity=".23" />
        <circle
          r="57"
          strokeDasharray=".3 6"
          strokeLinecap="round"
          opacity=".48"
        />
        <ellipse rx="82" ry="39" transform="rotate(-36)" opacity=".36" />
      </g>
      <g
        fill="var(--dial-tint)"
        stroke="var(--workspace-background)"
        strokeWidth=".7"
      >
        <circle cx="47" r="3" transform="rotate(-45)" />
        <circle cx="47" r="2.2" transform="rotate(66)" />
        <circle cx="68" r="2.4" transform="rotate(39)" />
        <circle cx="68" r="1.8" transform="rotate(-74)" />
        <circle cx="-47" r="2.3" />
      </g>
    </g>
  );
}

export default memo(function DiarySky({
  desktop,
  night,
  viewBox,
}: {
  desktop: boolean;
  night: boolean;
  viewBox: string;
}) {
  const id = useId();
  const fill = `url(#${id})`;
  return (
    <svg className="diary-sky" viewBox={viewBox} aria-hidden="true" fill="none">
      <defs>
        <radialGradient id={id} cx="32%" cy="24%" r="82%">
          <stop stopColor="var(--dial-light)" />
          <stop offset=".48" stopColor="var(--dial-pale)" />
          <stop offset="1" stopColor="var(--dial-shadow)" />
        </radialGradient>
        <radialGradient id={id + "-glow"}>
          <stop stopColor="var(--dial-pale)" stopOpacity=".4" />
          <stop offset="1" stopColor="var(--dial-pale)" stopOpacity="0" />
        </radialGradient>
      </defs>
      {desktop && (
        <g stroke="currentColor" strokeWidth=".7" opacity=".23">
          <path d="M-13 -248C106 -210 94 -123 21 -37S-15 172 68 241" />
          <path d="M-26 -223C94 -213 95 -98 14 -8S17 205 54 249" />
        </g>
      )}
      <g
        transform={
          desktop ? "translate(39.2 -120)" : "translate(64 -214) scale(1.33)"
        }
      >
        <circle r="62" fill={`url(#${id}-glow)`} />
        <Orbit />
        <g style={{ rotate: "var(--tilt)" }}>
          {night ? <Moon fill={fill} /> : <Sun fill={fill} />}
        </g>
      </g>
      <g transform={desktop ? "translate(39.2 120)" : "translate(64 214)"}>
        <Orbit reverse />
        <g
          className="diary-orbit"
          stroke="currentColor"
          opacity=".29"
          strokeWidth=".7"
        >
          <ellipse rx="85" ry="32" transform="rotate(38)" />
          <ellipse rx="85" ry="36" transform="rotate(38)" />
        </g>
        <Star x={20} y={-54} size={4} />
        <Star x={-7} y={63} size={3} />
        {!desktop && <Star x={0} y={0} size={11} />}
      </g>
    </svg>
  );
});
