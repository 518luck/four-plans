import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { artwork, defaultSeason } from "./sceneryArt";
import { groups, pieces, type Piece } from "./scenery";
import { Switch } from "@/components/ui/switch";
import { useDisabledScenery, setEnabled } from "./useDisabledScenery";
import "./life-map.css";

const descriptions: Record<Piece, string> = {
  blossom: "春樱沿坡，草色初生",
  green: "层林夹着一线清泉",
  maple: "金黄与朱红交错的山林",
  snow: "积雪覆山，松枝挂霜",
  winding: "从旗点沿山腰折返上行",
  bend: "小径绕过林间山脚",
  pass: "由两峰之间穿入山谷",
  bridge: "一弯石拱，横跨山涧",
  grove: "松林下的山间窄道",
  grass: "草丛沿着缓坡散落",
  thicket: "在山脚补一片树丛",
  reeds: "水边一簇簇芦苇",
  ring: "两侧山峰围合，中央留给旗点与山路",
  peak: "一座陡峰，适合放在转弯外侧",
  ridge: "连绵的低山，衔接两处山景",
  forest: "三株松树，点缀路旁和山脚",
  pagoda: "山丘上的小塔，标记一处里程碑",
  mist: "一缕薄雾，轻轻隔开前后山峦",
};
export default function SceneryLibrary({
  username,
  dark,
  onNotify,
  onBack,
}: {
  username: string;
  dark: boolean;
  onNotify: (message: string, error?: boolean) => void;
  onBack: () => void;
}) {
  const disabled = useDisabledScenery(username);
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
        开启的素材会随日期和季节自动融入画卷。山路与溪桥会在小旗附近出现。
      </p>
      {groups.map(({ title, ids }) => (
        <section key={title} className="mt-6">
          <h2 className="text-base font-medium">{title}</h2>
          <div className="scenery-grid">
            {ids.map((id) => {
              const season = defaultSeason(id);
              const { rock, layers } = artwork(
                id,
                season === -1 ? 2 : season,
                dark,
              );
              return (
                <label
                  key={id}
                  className="flex cursor-pointer flex-col gap-2 rounded-xl border p-3 text-sm hover:bg-muted/40"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="-12 -6 144 76"
                    className={
                      "scenery-art rounded-md" +
                      (disabled.has(id) ? " opacity-40" : "")
                    }
                  >
                    <defs>
                      <linearGradient
                        id={id + "-wash"}
                        gradientUnits="userSpaceOnUse"
                        x2="0"
                        y2="64"
                      >
                        <stop stopColor={rock} />
                        <stop offset=".75" stopColor={rock} stopOpacity=".8" />
                        <stop offset="1" stopColor={rock} stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    {layers.map(({ d, fill, opacity, transform }, i) => (
                      <path
                        key={i}
                        d={d}
                        fill={fill === "wash" ? "url(#" + id + "-wash)" : fill}
                        opacity={opacity}
                        transform={
                          transform &&
                          `translate(${transform[0]} ${transform[1]}) scale(${transform[2]})`
                        }
                      />
                    ))}
                  </svg>
                  <span className="flex items-center justify-between">
                    {pieces[id].label}
                    <Switch
                      aria-label={pieces[id].label}
                      checked={!disabled.has(id)}
                      onCheckedChange={(checked) => {
                        try {
                          setEnabled(username, id, checked);
                        } catch {
                          onNotify(
                            "无法保存素材开关，请检查浏览器存储设置",
                            true,
                          );
                        }
                      }}
                    />
                  </span>
                  <span className="text-left text-xs whitespace-normal text-muted-foreground">
                    {descriptions[id]}
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      ))}
    </section>
  );
}
