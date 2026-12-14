import { useId, useMemo } from "react";
import { albumRidges } from "./albumArt";
import { EffectPreview } from "./SkyLayer";
import { effects, type Asset, type Effect } from "./sky";
import { artwork, defaultSeason } from "./sceneryArt";
import { isRegional, regionalPieces } from "./regions";
import { pieces, type Piece } from "./scenery";

export function assetName(id: Asset) {
  if (isRegional(id)) return regionalPieces[id].label;
  if (id in effects) return effects[id as Effect];
  return pieces[id as keyof typeof pieces].label;
}

export function SceneryPrint({ id, dark }: { id: Asset; dark: boolean }) {
  return (
    <span className="album-print" aria-hidden="true">
      {id in effects ? (
        <EffectPreview id={id as Effect} />
      ) : (
        <Landscape id={id as Piece} dark={dark} />
      )}
    </span>
  );
}

function Landscape({ id, dark }: { id: Piece; dark: boolean }) {
  const key = useId();
  const ridges = useMemo(() => albumRidges(id, 3), [id]);
  const fixed = defaultSeason(id);
  const { rock, layers } = artwork(id, fixed < 0 ? 2 : fixed, dark);
  return (
    <svg aria-hidden="true" viewBox="-12 -10 144 79.2" className="scenery-art">
      <defs>
        <linearGradient
          id={key + "-wash"}
          gradientUnits="userSpaceOnUse"
          x2="0"
          y2="64"
        >
          <stop stopColor={rock} />
          <stop offset=".75" stopColor={rock} stopOpacity=".8" />
          <stop offset="1" stopColor={rock} stopOpacity="0" />
        </linearGradient>
        <linearGradient
          id={key + "-distance"}
          gradientUnits="userSpaceOnUse"
          x2="0"
          y2="100"
        >
          <stop offset=".34" stopColor={rock} />
          <stop offset="1" stopColor={rock} stopOpacity="0" />
        </linearGradient>
      </defs>
      <g
        fill={"url(#" + key + "-distance)"}
        transform="translate(-12 -12) scale(.72)"
      >
        {ridges.map(({ d }, i) => (
          <path key={i} d={d} opacity={0.24 + i * 0.12} />
        ))}
      </g>
      {layers.map(({ d, fill, opacity, transform }, i) => (
        <path
          key={i}
          d={d}
          fill={fill === "wash" ? "url(#" + key + "-wash)" : fill}
          opacity={opacity}
          transform={
            transform &&
            `translate(${transform[0]} ${transform[1]}) scale(${transform[2]})`
          }
        />
      ))}
    </svg>
  );
}
