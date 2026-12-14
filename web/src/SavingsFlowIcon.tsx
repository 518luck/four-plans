import { useId } from "react";

export default function SavingsFlowIcon({ income }: { income: boolean }) {
  const id = useId();
  return (
    <svg className="ledger-flow-icon" viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.7" y2="1">
          <stop stopColor={income ? "#99f5ce" : "#ffd09a"} />
          <stop offset="1" stopColor={income ? "#24b5a6" : "#fa705e"} />
        </linearGradient>
      </defs>
      {income ? (
        <>
          <rect x="4" y="11" width="38" height="30" rx="7" fill="#197e78" />
          <g transform="rotate(-17 24 16)">
            <rect x="9" y="6" width="29" height="19" rx="3" fill="#a9f3cb" />
            <rect x="12" y="9" width="23" height="13" rx="2" fill="#49bf94" />
            <circle cx="23" cy="16" r="4" fill="#d4ffe1" />
          </g>
          <rect
            x="4"
            y="16"
            width="39"
            height="26"
            rx="6"
            fill={`url(#${id})`}
          />
          <path d="M10 17h27" stroke="#dcfff7" strokeLinecap="round" />
          <path d="M36 24h9v11h-9a5.5 5.5 0 0 1 0-11" fill="#156d69" />
          <circle cx="36" cy="29.5" r="2" fill="#b4ffe8" />
        </>
      ) : (
        <>
          <g transform="rotate(-14 23 21)">
            <rect x="4" y="8" width="37" height="25" rx="5" fill="#db5946" />
            <path d="M4 14h37v5H4z" fill="#853c36" />
          </g>
          <rect
            x="6"
            y="15"
            width="39"
            height="26"
            rx="5"
            fill={`url(#${id})`}
          />
          <path d="M11 16h29" stroke="#ffe8cb" strokeLinecap="round" />
          <rect x="11" y="21" width="9" height="7" rx="1.5" fill="#fff1c1" />
          <path
            d="M12 35h10"
            stroke="#fff5ea"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="33" cy="33" r="4" fill="#d9473a" />
          <circle cx="38" cy="33" r="4" fill="#ffe5a4" fillOpacity=".9" />
        </>
      )}
    </svg>
  );
}
