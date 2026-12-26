import { errorFields, logger } from "../../../shared/logger.ts";
import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { filterScenery } from "./sceneryFilters";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { assetName, SceneryPrint } from "./SceneryPrint";
import type { Asset } from "./sky";
import { isRegional, regionalPieces, type RegionalPiece } from "./regions";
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

type LibraryProps = {
  username: string;
  dark: boolean;
  onNotify: (message: string, error?: boolean) => void;
};

const SceneryCard = memo(function SceneryCard({
  id,
  dark,
  username,
  onNotify,
  off,
}: LibraryProps & { id: Asset; off: boolean }) {
  const name = assetName(id);
  return (
    <label data-off={off} className="scenery-card">
      <CardPreview id={id} dark={dark} />
      <span className="album-caption">
        <span className="album-name">{name}</span>
        <span className="album-note">
          {isRegional(id) ? regionalPieces[id].description : descriptions[id]}
        </span>
        <Switch
          className="after:inset-x-0"
          size="sm"
          aria-label={name}
          checked={!off}
          onCheckedChange={(checked) => {
            try {
              setEnabled(username, id, checked);
            } catch (error) {
              logger.warn({
                event: "storage.write_failed",
                area: "localStorage",
                ...errorFields(error, [encodeURIComponent(username)]),
              });
              onNotify("无法保存素材开关，请检查浏览器存储设置", true);
            }
          }}
        />
      </span>
    </label>
  );
});

// Only the previews crossing the viewport boundary need to render again.
const slots = new WeakMap<Element, (near: boolean) => void>();

function CardPreview({ id, dark }: { id: Asset; dark: boolean }) {
  const [near, setNear] = useState(false);
  const register = useCallback((el: HTMLSpanElement | null) => {
    if (el) slots.set(el, setNear);
  }, []);
  return (
    <span ref={register} className="album-slot">
      {near && <SceneryPrint id={id} dark={dark} />}
    </span>
  );
}

export default function SceneryLibrary({
  username,
  dark,
  onNotify,
}: LibraryProps) {
  const disabled = useDisabledScenery(username);
  const [tabs, setTabs] = useState<Record<string, string>>({});
  const { visible, enabled, total } = filterScenery(tabs, disabled);
  const album = useRef<HTMLElement>(null);
  const desktop = useMediaQuery("(width > 900px)", { noSsr: true });
  useLayoutEffect(() => {
    const host = album.current!;
    const root = desktop ? host.closest("main") : null;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          slots.get(entry.target)?.(entry.isIntersecting);
      },
      { root, rootMargin: "100px 0px" },
    );
    // Fill the first screen before paint, including cards moved up by filtering.
    const viewport = root?.getBoundingClientRect();
    for (const slot of host.querySelectorAll(".album-slot")) {
      const { top, bottom } = slot.getBoundingClientRect();
      if (
        top < (viewport?.bottom ?? innerHeight) &&
        bottom > (viewport?.top ?? 0)
      )
        slots.get(slot)?.(true);
      observer.observe(slot);
    }
    return () => observer.disconnect();
  }, [tabs, desktop]);
  return (
    <section ref={album} className="life-map scenery-album" aria-label="素材库">
      <header className="map-heading">
        <h1>
          素材库
          <span aria-hidden="true" className="album-seal">
            山水
          </span>
        </h1>
        <span role="status" className="ml-auto text-sm text-muted-foreground">
          已开启 {enabled} / {total}
        </span>
      </header>
      {visible.map((section) => (
        <section key={section.title} className="album-section">
          <Tabs
            className="gap-5"
            value={section.active}
            onValueChange={(value) =>
              setTabs((current) => ({
                ...current,
                [section.title]: String(value),
              }))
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
                {section.ids.map((id) => (
                  <SceneryCard
                    key={id}
                    id={id}
                    dark={dark}
                    username={username}
                    off={disabled.has(id)}
                    onNotify={onNotify}
                  />
                ))}
              </div>
            </TabsContent>
          </Tabs>
        </section>
      ))}
    </section>
  );
}
