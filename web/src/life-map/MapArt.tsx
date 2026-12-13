import { useId } from "react";
import type { LifeMapScene, MapPoint } from "../../../shared/contracts";
import jade from "../assets/life-map/jade.webp";
import moon from "../assets/life-map/moon.webp";
import atlas from "../assets/life-map/atlas.webp";

export const paintings = {
  jade: {
    name: "青绿山河",
    image: jade,
    Pennant,
    Destination: Treasure,
    start: { x: 0.265, y: 0.66 },
    end: { x: 0.63, y: 0.18 },
  },
  moon: {
    name: "星月千岛",
    image: moon,
    Pennant: InkPennant,
    Destination: MountainSeal,
    start: { x: 0.235, y: 0.51 },
    end: { x: 0.845, y: 0.34 },
  },
  atlas: {
    name: "秘境寻宝",
    image: atlas,
    Pennant,
    Destination: Treasure,
    start: { x: 0.245, y: 0.5 },
    end: { x: 0.615, y: 0.16 },
  },
} satisfies Record<
  LifeMapScene,
  {
    name: string;
    image: string;
    Pennant: typeof Pennant;
    Destination: typeof Treasure;
    start: MapPoint;
    end: MapPoint;
  }
>;

function InkPennant({ reached = false }: { reached?: boolean }) {
  return (
    <svg
      className="map-pennant"
      viewBox="0 0 54 64"
      fill="#302d2a"
      aria-hidden="true"
    >
      <path d="M2 59q6-5 20-3l-5 1 9 1q-14 1-17 3l2-2z" opacity=".63" />
      <path d="M11 57 12 6l-1-2 3-3 2 3-1 3-1 46-1 6z" />
      <g fill={reached ? "#c38420" : "#b63324"}>
        <path d="M14 9C28 1 34 18 53 10L41 23l9 8C35 38 29 22 14 31Z" />
        <path
          d="M15 7C29 0 32 17 51 8 34 19 28 2 15 9ZM14 33C28 22 34 39 49 32 32 42 28 25 14 33Z"
          opacity=".75"
        />
        <path d="M13 9Q7 7 2 15l7-3-5 10 10-11Z" />
      </g>
      <path d="M15 10q6-4 13 0l-2 18q-6-1-11 2Z" fill="#481c12" opacity=".18" />
      {reached && (
        <path className="map-check" d="m20 18 5 3 12-8-12 14Z" fill="#fff7df" />
      )}
    </svg>
  );
}

function MountainSeal() {
  return (
    <svg viewBox="0 0 64 60" fill="#a63124" aria-hidden="true">
      <g transform="rotate(-4 32 30)">
        <path d="M9 8 24 7l1 1 27-1 3 2-1 19 1 2-1 22-25 1-3-1-16 1-1-18 1-3Z" />
        <path
          d="M14 13 32 12h18l-1 19 1 16-27 1-9-1 1-15Z"
          fill="none"
          stroke="#fcf0dc"
          strokeWidth="1.8"
        />
        <path
          d="M29 17 34 16 34 38 41 38 40 22 45 21 46 43 19 44 18 23 23 22 24 39 30 38Z"
          fill="#fcf0dc"
        />
      </g>
    </svg>
  );
}

function Pennant({ reached = false }: { reached?: boolean }) {
  const cloth = useId();
  return (
    <svg
      className="map-pennant"
      viewBox="0 0 54 64"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={cloth} x1="0" x2="1" y1="0" y2=".4">
          <stop stopColor={reached ? "#f9b22b" : "#ff6442"} />
          <stop offset=".42" stopColor={reached ? "#ffdf74" : "#ff4229"} />
          <stop offset=".76" stopColor={reached ? "#e58a10" : "#bf201f"} />
          <stop offset="1" stopColor={reached ? "#ffbf2e" : "#eb3c2a"} />
        </linearGradient>
      </defs>
      <ellipse
        cx="13"
        cy="57"
        rx="11"
        ry="5"
        fill="#36240a66"
        stroke="#fff1b9"
        strokeWidth="1.5"
      />
      <ellipse
        cx="13"
        cy="57"
        rx="6"
        ry="3.3"
        fill={reached ? "#ffcf46" : "#ff4c2d"}
        stroke="#fff3cc"
        strokeWidth="2"
      />
      <path
        d="M13 56V7"
        stroke="#512a14"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M12.5 55V7"
        stroke="#ffda85"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M15 10C28 2 36 20 52 12L44 24L51 33C35 40 28 21 15 30Z"
        stroke="#6a381b"
        strokeWidth="3.3"
        strokeLinejoin="round"
      />
      <path
        d="M15 10C28 2 36 20 52 12L44 24L51 33C35 40 28 21 15 30Z"
        fill={`url(#${cloth})`}
        stroke="#ffefb1"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {reached ? (
        <path
          className="map-check"
          d="m22 18 4 4 8-8"
          stroke="#67330b"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path d="M27 13q1 5 6 6-5 1-6 6-1-5-6-6 5-1 6-6" fill="#fff4c8" />
      )}
      <circle
        cx="13"
        cy="5"
        r="4"
        fill="#ffc743"
        stroke="#663911"
        strokeWidth="1.5"
      />
      <circle cx="12" cy="4" r="1.65" fill="#fff5bd" />
    </svg>
  );
}

function Treasure() {
  return (
    <svg viewBox="0 0 64 60" fill="none" aria-hidden="true">
      <ellipse cx="32" cy="53" rx="28" ry="5" fill="#2d170979" />
      <g strokeLinejoin="round" stroke="#51200d" strokeWidth="2">
        <path
          d="M7 31V24Q7 12 19 12H45Q57 12 57 24V31L54 51Q32 56 10 51Z"
          fill="#ffdc78"
          stroke="#ffefb1"
          strokeWidth="5"
        />
        <path d="M9 30H55V50Q32 54 9 50Z" fill="#a53a16" />
        <path d="M8 30V24Q8 13 19 13H45Q56 13 56 24V30Z" fill="#de5520" />
        <path
          d="M10 23Q12 16 20 16H44Q52 16 54 23"
          stroke="#ffab36"
          strokeWidth="3"
        />
        <path
          d="M14 29V23Q14 16 19 13H25Q20 16 20 24V51H14ZM50 29V23Q50 16 45 13H39Q44 16 44 24V51H50Z"
          fill="#ffca4b"
        />
        <path d="M7 27H57V33H7Z" fill="#ffdc60" />
        <path d="M25 27H39V36L32 42L25 36Z" fill="#fff2a0" />
        <path d="M32 29L36 33L32 38L28 33Z" fill="#e63818" strokeWidth="1.5" />
      </g>
      <path d="M13 48Q32 51 51 48" stroke="#ffb931" strokeWidth="2" />
      <path
        d="M51 0Q52 9 60 10Q52 11 51 20Q50 11 42 10Q50 9 51 0ZM9 5Q10 11 15 12Q10 13 9 19Q8 13 3 12Q8 11 9 5Z"
        fill="#fff7c6"
        stroke="#d68a1c"
      />
    </svg>
  );
}
