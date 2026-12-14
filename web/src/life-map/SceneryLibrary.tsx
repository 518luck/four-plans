import { useMemo, useReducer } from "react";
import {
  categories,
  allScenery,
  changeFilter,
  filterScenery,
} from "./sceneryFilters";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import SelectField from "../SelectField";
import { albumRidges } from "./albumArt";
import { EffectPreview } from "./SkyLayer";
import { effects, type Asset, type Effect } from "./sky";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { artwork, defaultSeason } from "./sceneryArt";
import {
  isRegional,
  regions,
  regionalPieces,
  type RegionalPiece,
} from "./regions";
import { pieces, type Piece } from "./scenery";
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
  ring: "双峰环抱，山路穿行",
  peak: "孤峰矗立在弯道外侧",
  ridge: "低山连绵，远近相接",
  forest: "三株青松，立在山脚",
  pagoda: "山丘小塔，标记里程碑",
  mist: "薄雾轻绕，山峦隐现",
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
  const [filters, dispatch] = useReducer(changeFilter, allScenery);
  const { category, season, region } = filters;
  const { visible, enabled, total } = filterScenery(filters, disabled);
  return (
    <section className="life-map scenery-album" aria-label="素材库">
      <header className="map-heading">
        <h1>
          素材库
          <span aria-hidden="true" className="album-seal">
            山水
          </span>
        </h1>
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
            ...categories.map(({ title }) => ({ value: title, label: title })),
            { value: "regional", label: "地域专属" },
          ]}
          onValueChange={(value) => dispatch({ type: "category", value })}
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
          onValueChange={(value) => dispatch({ type: "season", value })}
        />
        <SelectField
          size="sm"
          aria-label="地域"
          value={region}
          items={[
            { value: "all", label: "全部地域" },
            ...regions.map(({ title }) => ({ value: title, label: title })),
          ]}
          onValueChange={(value) => dispatch({ type: "region", value })}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={
            category === "all" &&
            season === "all" &&
            region === "all" &&
            visible.every((s) => s.active === "all")
          }
          onClick={() => dispatch({ type: "reset" })}
        >
          重置
        </Button>
        <span role="status" className="ml-auto text-sm text-muted-foreground">
          已开启 {enabled} / {total}
        </span>
      </div>
      {visible.map((section) => (
        <section key={section.title} className="album-section">
          <Tabs
            className="gap-5"
            value={section.active}
            onValueChange={(value) =>
              dispatch({
                type: "tab",
                section: section.title,
                value: String(value),
              })
            }
          >
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 max-sm:flex-col max-sm:items-start">
              <h2 className="album-title">{section.title}</h2>
              <TabsList
                variant="line"
                aria-label={section.title}
                className="max-w-full flex-wrap justify-start gap-y-2 p-0 group-data-horizontal/tabs:h-auto max-sm:gap-x-0.5"
              >
                <TabsTrigger value="all" className="flex-none max-sm:px-1">
                  全部
                </TabsTrigger>
                {section.groups.map(({ title, coverage }) => (
                  <TabsTrigger
                    key={title}
                    value={title}
                    title={coverage}
                    className="flex-none max-sm:px-1"
                  >
                    {title}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value={section.active}>
              {section.coverage && (
                <p className="pb-2 text-xs text-muted-foreground">
                  {section.coverage}
                </p>
              )}
              <div className="scenery-grid">
                {section.ids.map((id) => {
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
                      <span className="album-print">
                        {id in effects ? (
                          <EffectPreview id={id as Effect} />
                        ) : (
                          <Landscape
                            id={id as Piece}
                            dark={dark}
                            season={season === "all" ? 2 : Number(season)}
                          />
                        )}
                      </span>
                      <span className="album-caption">
                        <span className="album-name">{name}</span>
                        <span className="album-note">
                          {isRegional(id)
                            ? regionalPieces[id].description
                            : descriptions[id]}
                        </span>
                        <Switch
                          className="after:inset-x-0"
                          size="sm"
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
                    </label>
                  );
                })}
              </div>
            </TabsContent>
          </Tabs>
        </section>
      ))}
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
  const ridges = useMemo(() => albumRidges(id, 3), [id]);
  const fixed = defaultSeason(id);
  const { rock, layers } = artwork(id, fixed < 0 ? season : fixed, dark);
  return (
    <svg aria-hidden="true" viewBox="-12 -10 144 79.2" className="scenery-art">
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
        <linearGradient
          id={id + "-distance"}
          gradientUnits="userSpaceOnUse"
          x2="0"
          y2="100"
        >
          <stop offset=".34" stopColor={rock} />
          <stop offset="1" stopColor={rock} stopOpacity="0" />
        </linearGradient>
      </defs>
      <g
        fill={"url(#" + id + "-distance)"}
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
