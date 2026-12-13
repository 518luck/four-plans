import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pieces, choices, type Piece } from "./scenery";
import "./life-map.css";

const descriptions: Record<Piece, string> = {
  ring: "两侧山峰围合，中央留给旗点与山路",
  peak: "一座陡峰，适合放在转弯外侧",
  ridge: "连绵的低山，衔接两处山景",
  forest: "三株松树，点缀路旁和山脚",
  pagoda: "山丘上的小塔，标记一处里程碑",
  mist: "一缕薄雾，轻轻隔开前后山峦",
};
export default function SceneryLibrary({
  onChoose,
  onBack,
}: {
  onChoose: (piece: Piece) => void;
  onBack: () => void;
}) {
  return (
    <section className="life-map" aria-label="素材库">
      <header className="map-heading">
        <h1>素材库</h1>
        <Button variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" />
          返回人生地图
        </Button>
      </header>
      <p className="text-sm text-muted-foreground">
        选择一件素材，回到画卷后点小旗或空白处放置。每件素材都可以重复使用。
      </p>
      <div className="scenery-grid">
        {choices.map((id) => (
          <Button
            key={id}
            variant="outline"
            className="h-auto flex-col items-stretch gap-3 p-4"
            aria-label={"使用" + pieces[id].label}
            onClick={() => onChoose(id)}
          >
            <svg
              aria-hidden="true"
              viewBox="-12 -6 144 76"
              className="scenery-art"
            >
              <defs>
                <linearGradient id={id + "-wash"} x2="0" y2="1">
                  <stop stopColor="currentColor" />
                  <stop
                    offset=".75"
                    stopColor="currentColor"
                    stopOpacity=".8"
                  />
                  <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
              </defs>
              {pieces[id].layers.map((d, i) => (
                <path
                  key={i}
                  d={d}
                  fill={
                    id === "mist" ||
                    (i === 2 && (id === "forest" || id === "pagoda"))
                      ? "currentColor"
                      : "url(#" + id + "-wash)"
                  }
                  opacity={0.42 + i * 0.23}
                />
              ))}
            </svg>
            <span className="flex items-center justify-between">
              {pieces[id].label}
              <ArrowUpRight data-icon="inline-end" />
            </span>
            <span className="text-left text-xs whitespace-normal text-muted-foreground">
              {descriptions[id]}
            </span>
          </Button>
        ))}
      </div>
    </section>
  );
}
