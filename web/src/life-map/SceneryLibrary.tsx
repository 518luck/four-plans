import { useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  const [filter, setFilter] = useState("all");
  const [category, setCategory] = useState("general");
  const [region, setRegion] = useState("全部");
  const regional = category === "regional";
  const k = Number(filter);
  const sections: { title: string; coverage?: string; ids: Asset[] }[] =
    regional
      ? regions.filter((r) => region === "全部" || r.title === region)
      : [...effectGroups, ...groups]
          .map(({ title, ids }) => ({
            title,
            ids: (ids as Asset[]).filter(
              (id) => filter === "all" || inSeason(id, k),
            ),
          }))
          .filter((g) => g.ids.length);
  const shown = sections.flatMap((g) => g.ids);
  return (
    <section className="life-map" aria-label="素材库">
      <header className="map-heading">
        <h1>素材库</h1>
        <Button variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" />
          返回人生地图
        </Button>
      </header>
      <Tabs
        className="pb-3"
        value={category}
        onValueChange={(value) => setCategory(String(value))}
      >
        <TabsList variant="line" aria-label="素材分类">
          <TabsTrigger value="general">通用素材</TabsTrigger>
          <TabsTrigger value="regional">地域专属</TabsTrigger>
        </TabsList>
      </Tabs>
      <p className="text-sm text-muted-foreground">
        {regional
          ? "根据「我的地点」的地名和日期自动布景。旅行期间优先展示目的地，筛选仅影响预览。"
          : "昼夜按北京时间变化，天气随画卷季节模拟。开关对所有适用季节生效。"}
      </p>
      <div className="scenery-filter">
        {regional ? (
          <Tabs
            value={region}
            onValueChange={(value) => setRegion(String(value))}
          >
            <TabsList aria-label="按地域筛选" className="region-tabs">
              {["全部", ...regions.map((r) => r.title)].map((title) => (
                <TabsTrigger key={title} value={title}>
                  {title}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        ) : (
          <Tabs
            value={filter}
            onValueChange={(value) => setFilter(String(value))}
          >
            <TabsList aria-label="按季节筛选">
              {["all", "1", "2", "3", "0"].map((v, i) => (
                <TabsTrigger key={v} value={v}>
                  {["全部", "春", "夏", "秋", "冬"][i]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        <span className="text-sm text-muted-foreground">
          已开启 {shown.filter((id) => !disabled.has(id)).length} /{" "}
          {shown.length}
        </span>
      </div>
      {sections.map((section) => {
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
                        season={regional || filter === "all" ? 2 : k}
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
