import { memo } from "react";
import solarDisc from "../assets/sun-171.jpg";
import type { Daylight } from "./calendar";
import { paint, round, Star } from "./Ornaments";

export function SmallSun({ id, period }: { id: string; period: Daylight }) {
  if (period === "noon")
    return (
      <>
        <circle r="12" fill={paint(id, "shine")} />
        <g fill="var(--dial-glow)" opacity=".76">
          {Array.from({ length: 8 }, (_, i) => (
            <path
              key={i}
              transform={`rotate(${i * 45}) translate(0 -5.6)`}
              d={`M-.42 0Q-.17 -1.2 0 ${i % 2 ? -1.81 : -3.12}Q.17 -1.2 .42 0Z`}
            />
          ))}
        </g>
        <circle
          r="4.8"
          fill={paint(id, "sun")}
          stroke="var(--dial-glow)"
          strokeWidth=".52"
        />
      </>
    );
  const rise = period === "sunrise";
  return (
    <g stroke="var(--dial-glow)" strokeWidth=".73">
      <circle r="10" fill={paint(id, "shine")} stroke="none" opacity=".75" />
      <g transform={rise ? "translate(0 2)" : "translate(0 -.35)"}>
        <path
          d={`M-5.8 0A5.8 ${rise ? 6.6 : 4.1} 0 0 1 5.8 0Z`}
          fill={paint(id, rise ? "sun" : "set")}
        />
        <path d="M-8.3 0H8.3 M-4.6 2.36H4.6 M-1.8 4.48H1.8" strokeWidth=".81" />
      </g>
      <path d="M-7.3 -1.3l-1.1 -.6 M7.3 -1.3l1.1 -.6 M0 -6.3v-1.92 M5.4 -4.1l1.06 -1.06 M-5.4 -4.1l-1.06 -1.06" />
    </g>
  );
}

const reflections = [
  [0.9, 18.7, 0],
  [1.86, 12, -2],
  [2.84, 14, 1.42],
  [3.9, 8.5, -0.5],
  [4.78, 10, 1.3],
  [5.8, 6.1, -0.86],
  [6.9, 9.1, -1.1],
  [8.1, 4.2, 1.4],
  [9.04, 6.75, 0.87],
  [10.48, 4.7, -0.91],
  [12.04, 3.1, 0.87],
  [13.76, 4.8, 0],
  [16, 2.6, -0.62],
  [18.2, 1.57, 0.55],
];

function Landscape({ id, x, late }: { id: string; x: number; late: boolean }) {
  const range = paint(id, "distance");
  return (
    <g transform="translate(0 4.3)">
      <ellipse cx={x} rx="26" ry="2.73" fill={paint(id, "shine")} />
      <ellipse cx={x} cy=".62" rx="22" ry=".48" fill={paint(id, "beam")} />
      <g fill={range}>
        <path
          opacity=".35"
          d="M-34 -6Q-31 -6.3 -27 -5.4T-21.5 -5.8Q-18.7 -6.6 -14 -3.36Q-10 -2.5 -8 -3.1T-2 -.92L3 .2H-34Z"
        />
        <path
          opacity=".49"
          d="M2 0Q8 -.9 11 -2.6Q15 -4.7 18 -3.8Q20 -4.5 22 -6.3Q23.8 -7.9 25 -7.3T29 -6.7L35 -8V.25H2Z"
        />
        <path
          opacity=".78"
          d="M-36 -3.76C-30 -6 -27 -2.76 -26 -3.25Q-22 -3.9 -19 -2.5T-15 -1.83Q-13 -2.1 -7 -.09H-36Z"
        />
        <path
          opacity=".92"
          d="M9 0Q14 -1.8 16 -1.9T22 -3.48Q26 -5 29 -4.13L35 -4V.2Z"
        />
      </g>
      <path
        stroke={range}
        opacity=".89"
        strokeWidth=".75"
        d="M-34 .13Q-18 -.16 2 0T34 -.14"
      />
      <path
        stroke={range}
        opacity=".53"
        strokeWidth=".44"
        d="M-30 1.55Q-23 1.94 -11 1.4M12 2Q23 2.4 30 1.89M-26 4Q-21 4.44 -14 4.04M10 4.7Q16 4.2 22 4.59M-22 7Q-17 7.42 -14 7.1M14 8.9l8 -.33M-18 11l8.5 .42M6 13.8l6.2 -.26"
      />
      <g transform={`translate(${x} 0)`}>
        <ellipse
          cy="4.3"
          rx="20"
          ry="9.5"
          fill={paint(id, "shine")}
          opacity=".8"
        />
        {reflections.map(([y, w, dx], i) => (
          <path
            key={i}
            transform={`translate(${dx} ${round(y * (late ? 1.12 : 1))})`}
            d={`M-${w} 0Q-.8 ${i % 2 ? -1.13 : -0.51} ${w} -.2Q2 ${i % 2 ? 0.33 : 0.91} -${w} 0Z`}
            fill={paint(id, "water")}
            opacity={0.92 - i * 0.022}
          />
        ))}
        <Star id={id} x={-7.7} y={4.74} size={1.57} />
        <Star id={id} x={5.05} y={8.78} size={1.8} />
        <Star id={id} x={-2.2} y={13.7} size={1.17} />
      </g>
    </g>
  );
}

export const Sun = memo(function Sun({
  id,
  period,
}: {
  id: string;
  period: Daylight;
}) {
  const high = period === "noon";
  const late = period === "sunset";
  const x = late ? 2.1 : -2.1;
  return (
    <>
      <defs>
        <radialGradient id={id + "-sun-glow"}>
          <stop offset=".58" stopColor="#ffb530" stopOpacity=".65" />
          <stop offset=".75" stopColor="#ff952b" stopOpacity=".38" />
          <stop offset="1" stopColor="#ff8420" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id + "-corona"}>
          <stop offset=".78" stopColor="white" />
          <stop offset=".86" stopColor="#555" />
          <stop offset="1" stopColor="black" />
        </radialGradient>
        <mask id={id + "-sun-mask"}>
          <circle r="31" fill={paint(id, "corona")} />
        </mask>
        <filter id={id + "-sun-color"} colorInterpolationFilters="sRGB">
          <feComponentTransfer>
            <feFuncR type="gamma" amplitude="1.6" exponent=".48" />
            <feFuncG type="gamma" amplitude="1.32" exponent=".6" />
            <feFuncB type="gamma" amplitude=".9" exponent=".6" />
          </feComponentTransfer>
        </filter>
        <g id={id + "-solar-disc"}>
          <circle r="41" fill={paint(id, "sun-glow")} />
          <image
            href={solarDisc}
            x="-31"
            y="-31"
            width="62"
            height="62"
            mask={paint(id, "sun-mask")}
            filter={paint(id, "sun-color")}
          />
        </g>
      </defs>
      {high ? (
        <use href={`#${id}-solar-disc`} />
      ) : (
        <>
          <clipPath id={id + "-disc"}>
            <circle r="32.6" />
          </clipPath>
          <clipPath id={id + "-horizon"}>
            <path d="M-39 -65H39V4.3Q11 4 -1 4.3T-39 4.3Z" />
          </clipPath>
          <g clipPath={paint(id, "disc")}>
            <circle r="32.6" fill={paint(id, "shine")} opacity=".38" />
            <g clipPath={paint(id, "horizon")}>
              <use
                href={`#${id}-solar-disc`}
                transform={`translate(${x} ${late ? 9 : -1.5}) scale(.82)`}
                style={{
                  filter: late ? "hue-rotate(-23deg)" : "hue-rotate(-8deg)",
                }}
              />
            </g>
            <Landscape id={id} x={x} late={late} />
          </g>
        </>
      )}
    </>
  );
});
