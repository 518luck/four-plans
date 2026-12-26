import { memo, useId, useMemo, useRef } from "react";
import { daylight, diaryMoon, type Period } from "./diary-sky/calendar";
import {
  degrees,
  Orbit,
  paint,
  round,
  SkyPaint,
  Star,
} from "./diary-sky/Ornaments";
import { RotatingGlobe } from "./diary-sky/RotatingGlobe";
import { MoonMarker, NorthStar } from "./diary-sky/Moon";
import { SolarSystem } from "./diary-sky/SolarSystem";
import { StarChart } from "./diary-sky/StarChart";
import { SmallSun, Sun } from "./diary-sky/Sun";
import type { DialLayout } from "./DiaryDateDial";
import "./diary-sky.css";

const labels = { sunrise: "日出", noon: "太阳", sunset: "日落" };

const Crown = memo(function Crown({
  id,
  night,
  slot,
}: {
  id: string;
  night: boolean;
  slot: number;
}) {
  return Array.from({ length: night ? 8 : 7 }, (_, i) => {
    const angle = (night ? (i - 3.5) * 32 : (i - 3) * 37) * degrees;
    const selected = i === slot;
    const major = night || i % 3 === 0;
    return (
      <g
        key={i}
        transform={`translate(${round(40 * Math.cos(angle))} ${round(40 * Math.sin(angle))})`}
      >
        <circle r={major ? 5.8 : 3.2} fill="var(--workspace-background)" />
        {night ? (
          <MoonMarker id={id} phase={i / 8} radius={4.42} />
        ) : major ? (
          <g transform="scale(.64)">
            <SmallSun id={id} period={daylight[i / 3]} />
          </g>
        ) : i % 2 ? (
          <circle r="1.33" fill="var(--dial-hot)" />
        ) : (
          <Star id={id} size={4.08} />
        )}
        {selected && (
          <g strokeWidth=".75">
            <circle r="6.85" stroke="var(--dial-glow)" opacity=".72" />
            <circle r="8.3" stroke="var(--dial-pale)" opacity=".79" />
          </g>
        )}
      </g>
    );
  });
});

const ConnectingLines = memo(function ConnectingLines({ id }: { id: string }) {
  return (
    <g stroke={paint(id, "silk")}>
      <path
        d="M10 -232C122 -162 55 -74 34 0Q23 34 9 79"
        opacity=".8"
        strokeWidth=".72"
      />
      <path
        d="M-34 -207C82 -195 88 -117 34 0Q26 25 26 82"
        opacity=".57"
        strokeWidth=".65"
      />
      <path
        d="M28 -210h.01 M58 -186h.01 M47 -58h.01 M13 -41h.01 M27 52h.01 M9 206h.01 M31 213h.01"
        stroke="currentColor"
        opacity=".48"
        strokeWidth="1.8"
      />
      <g stroke="none">
        <Star id={id} x={52} y={-201} size={4.62} />
        <Star id={id} x={16} y={57} size={3.4} />
      </g>
    </g>
  );
});

type Props = {
  desktop: boolean;
  period: Period;
  date: string;
  neighbor: string;
  progress: number;
  layout: DialLayout;
};

export default memo(function DiarySky({
  desktop,
  period,
  date,
  neighbor,
  progress,
  layout,
}: Props) {
  const id = useId();
  const miniSun = useRef<HTMLCanvasElement>(null);
  const { width, height, center, inset } = layout;
  const viewBox = `0 ${-height / 2} ${width} ${height}`;
  const month = Number(date.slice(5, 7));
  const orb = useMemo(
    () => (period === "night" ? diaryMoon(date) : period),
    [date, period],
  );
  const adjacent = useMemo(
    () =>
      period === "night" && neighbor !== date ? diaryMoon(neighbor) : null,
    [date, neighbor, period],
  );
  const night = typeof orb !== "string";
  const phase = night ? orb.fraction : 0;
  // 农历月底到初一走过 1 和 0 的接缝，不反向经过满月。
  let delta = adjacent ? adjacent.fraction - phase : 0;
  if (Math.abs(delta) > 0.5) delta -= Math.sign(delta);
  const light = (phase + delta * progress + 1) % 1;
  const label = night ? `月亮，${orb.label}，${month} 月星图` : labels[orb];
  return (
    <>
      <svg
        className="diary-sky"
        viewBox={viewBox}
        role="img"
        aria-label={label}
        aria-describedby={night ? id + "-chart" : undefined}
        fill="none"
        strokeLinecap="round"
      >
        <SkyPaint id={id} night={night} />
        <defs>
          {/* 让星光沿着月盘内侧淡出，日期在滚动中也保持清晰。 */}
          <radialGradient
            id={id + "-veil"}
            gradientUnits="userSpaceOnUse"
            cx={center}
            cy="0"
            r={layout.月.radius - inset}
          >
            <stop offset=".96" stopColor="white" />
            <stop offset=".973" stopColor="white" stopOpacity=".88" />
            <stop offset=".985" stopColor="white" stopOpacity="0" />
          </radialGradient>
          <mask
            id={id + "-margin"}
            maskUnits="userSpaceOnUse"
            x="0"
            y={-height / 2}
            width={width}
            height={height}
          >
            <rect
              y={-height / 2}
              width={width}
              height={height}
              fill={paint(id, "veil")}
            />
          </mask>
        </defs>
        <g mask={desktop ? paint(id, "margin") : undefined}>
          {desktop && <ConnectingLines id={id} />}
          <g
            transform={
              desktop
                ? "translate(19 -105) scale(.7)"
                : "translate(69 -217) rotate(90) scale(1.12)"
            }
          >
            <Orbit id={id} />
            <Crown
              id={id}
              night={night}
              slot={night ? orb.slot : daylight.indexOf(orb) * 3}
            />
            {night ? (
              <RotatingGlobe phase={light} />
            ) : (
              <Sun id={id} period={orb} miniSun={miniSun} />
            )}
          </g>
          {night ? (
            <g
              transform={
                desktop
                  ? "translate(20 115) rotate(5.4) scale(.7)"
                  : "translate(72 215) rotate(66) scale(.92)"
              }
            >
              <StarChart id={id} month={month} />
            </g>
          ) : (
            <g
              transform={
                desktop
                  ? "translate(18 115) scale(.7)"
                  : "translate(67 217) rotate(90) scale(1.12)"
              }
            >
              <SolarSystem id={id} miniSun={miniSun} />
            </g>
          )}
        </g>
      </svg>
      <svg
        className="diary-hands"
        viewBox={viewBox}
        fill="none"
        strokeLinecap="round"
        aria-hidden="true"
      >
        {(["月", "日"] as const).map((unit) => {
          const inner = unit === "月";
          return (
            <g
              key={unit}
              transform={`translate(${center + layout[unit].radius} 0) ${desktop ? "scale(.7)" : "rotate(90) scale(1.4)"}`}
            >
              <circle r="12.3" fill="var(--workspace-background)" />
              <circle
                r="10.45"
                stroke="currentColor"
                strokeOpacity=".51"
                strokeWidth=".66"
                fill={paint(id, "halo")}
              />
              {inner && (
                <circle
                  r="8.34"
                  stroke="var(--dial-pale)"
                  opacity=".57"
                  strokeWidth=".55"
                />
              )}
              {night ? (
                inner ? (
                  <MoonMarker id={id} phase={light} radius={6.83} />
                ) : (
                  <NorthStar id={id} />
                )
              ) : (
                <g transform="scale(.9)">
                  <SmallSun id={id} period={inner ? orb : "noon"} />
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </>
  );
});
