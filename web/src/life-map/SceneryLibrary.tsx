import { useState } from "react";
import SelectField from "../SelectField";
import { EffectPreview } from "./SkyLayer";
import {
  effectGroups,
  effects,
  inSeason,
  type Asset,
  type Effect,
} from "./sky";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { artwork, defaultSeason } from "./sceneryArt";
import {
  isRegional,
  regions,
  regionalPieces,
  type RegionalPiece,
} from "./regions";
import { groups, pieces, type Piece } from "./scenery";
import { Switch } from "@/components/ui/switch";
import { useDisabledScenery, setEnabled } from "./useDisabledScenery";
import "./life-map.css";

const descriptions: Record<Exclude<Asset, RegionalPiece>, string> = {
  sunrise: "清晨 · 晨光渐暖",
  sun: "白昼 · 随时辰西移",
  sunset: "傍晚 · 霞光渐隐",
  moon: "夜间 · 月上山巅",
  stars: "晴夜 · 星光明灭",
  meteor: "晴夜 · 偶尔划过",
  clouds: "四季 · 薄云缓行",
  birds: "白昼 · 群鸟掠过",
  drizzle: "春夏秋 · 斜风细雨",
  flurry: "冬季 · 雪花轻落",
  rainbow: "春夏 · 晴空彩虹",
  storm: "春夏秋 · 雷电骤雨",
  blizzard: "冬季 · 狂风卷雪",
  dust: "春秋 · 风沙漫天",
  petals: "春季 · 花瓣随风",
  butterfly: "春夏 · 日间振翅",
  firefly: "夏夜 · 流萤明灭",
  leaves: "秋季 · 红叶飘落",
  lantern: "秋冬 · 夜灯升空",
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
  const [category, setCategory] = useState("all");
  const [season, setSeason] = useState("all");
  const [region, setRegion] = useState("all");
  const sections: { title: string; coverage?: string; ids: Asset[] }[] = [
    ...(category === "regional" ? [] : [...effectGroups, ...groups]),
    ...(category === "general"
      ? []
      : regions.filter((r) => region === "all" || r.title === region)),
  ];
  const visible = sections
    .map((section) => ({
      ...section,
      ids: section.ids.filter(
        (id) => season === "all" || inSeason(id, Number(season)),
      ),
    }))
    .filter((section) => section.ids.length);
  const shown = visible.flatMap((g) => g.ids);
  return (
    <section className="life-map" aria-label="素材库">
      <header className="map-heading">
        <h1>素材库</h1>
        <Button variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" />
          返回人生地图
        </Button>
      </header>
      <div className="scenery-filter" role="group" aria-label="素材筛选">
        <SelectField
          size="sm"
          aria-label="素材分类"
          value={category}
          items={[
            { value: "all", label: "全部分类" },
            { value: "general", label: "通用素材" },
            { value: "regional", label: "地域专属" },
          ]}
          onValueChange={(value) => {
            setCategory(value);
            setRegion("all");
          }}
        />
        <SelectField
          size="sm"
          aria-label="季节"
          value={season}
          items={[
            { value: "all", label: "全部季节" },
            { value: "1", label: "春季" },
            { value: "2", label: "夏季" },
            { value: "3", label: "秋季" },
            { value: "0", label: "冬季" },
          ]}
          onValueChange={setSeason}
        />
        <SelectField
          size="sm"
          aria-label="地域"
          value={region}
          items={[
            { value: "all", label: "全部地域" },
            ...regions.map(({ title }) => ({ value: title, label: title })),
          ]}
          onValueChange={(value) => {
            setRegion(value);
            if (value !== "all") setCategory("regional");
          }}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={category === "all" && season === "all" && region === "all"}
          onClick={() => {
            setCategory("all");
            setSeason("all");
            setRegion("all");
          }}
        >
          重置
        </Button>
        <span role="status" className="ml-auto text-sm text-muted-foreground">
          已开启 {shown.filter((id) => !disabled.has(id)).length} /{" "}
          {shown.length}
        </span>
      </div>
      {visible.map((section) => {
        const { title, ids } = section;
        return (
          <section key={title} className="mt-6">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 className="text-base font-medium">{title}</h2>
              {section.coverage && (
                <span className="text-xs text-muted-foreground">
                  {section.coverage}
                </span>
              )}
            </div>
            <div className="scenery-grid">
              {ids.map((id) => {
                const name = isRegional(id)
                  ? regionalPieces[id].label
                  : id in effects
                    ? effects[id as Effect]
                    : pieces[id as keyof typeof pieces].label;
                return (
                  <label
                    key={id}
                    data-off={disabled.has(id)}
                    className="scenery-card"
                  >
                    {id in effects ? (
                      <EffectPreview id={id as Effect} dark={dark} />
                    ) : (
                      <Landscape
                        id={id as Piece}
                        dark={dark}
                        season={season === "all" ? 2 : Number(season)}
                      />
                    )}
                    <span className="flex items-center justify-between">
                      {name}
                      <Switch
                        aria-label={name}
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
                    <span className="text-xs text-muted-foreground">
                      {isRegional(id)
                        ? regionalPieces[id].description
                        : descriptions[id]}
                    </span>
                  </label>
                );
              })}
            </div>
          </section>
        );
      })}
    </section>
  );
}

function Landscape({
  id,
  dark,
  season,
}: {
  id: Piece;
  dark: boolean;
  season: number;
}) {
  const fixed = defaultSeason(id);
  const { rock, layers } = artwork(id, fixed < 0 ? season : fixed, dark);
  return (
    <svg aria-hidden="true" viewBox="-12 -6 144 76" className="scenery-art">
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
  );
}
