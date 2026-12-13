import { defaultSeason, seasons } from "./sceneryArt";
import { layoutStamps, pieces, type Stamp, type Tool } from "./scenery";
import { updateScenery, type SceneryEdit } from "./sceneryEdit";
import SelectField from "../SelectField";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  FlagTriangleRight,
  Minus,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LifeMap, LifeMapFlag, MapPoint } from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";
import { axisHeight, paintMap, type Hit } from "./paintMap";
import { clamp, dayNumber, isoDate, mapPoint, zoomAt } from "./geometry";

type Props = {
  tool: Tool;
  onTool: (tool: Tool) => void;
  username: string;
  onLibrary: () => void;
  dark: boolean;
  map: LifeMap;
  placing: LifeMapFlag | null;
  busy: boolean;
  onSelect: (id: number) => void;
  onCancel: () => void;
  onPlace: (point: MapPoint) => void;
  onNotify: (text: string, error?: boolean) => void;
};

function home(span: number, preview = 0) {
  return { span, left: preview - span / 3, preview };
}
export default function MapCanvas({
  tool,
  onTool,
  username,
  onLibrary,
  dark,
  map: { flags },
  placing,
  busy,
  onSelect,
  onCancel,
  onPlace,
  onNotify,
}: Props) {
  const storageKey = "four-plans-scenery:" + username;
  const [stamps, setStamps] = useState<Stamp[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    } catch {
      return [];
    }
  });
  const [season, setSeason] = useState(-1);
  useEffect(() => {
    if (tool && tool !== "erase") setSeason(defaultSeason(tool));
  }, [tool]);
  const [size, setSize] = useState(1.5);
  const [history, setHistory] = useState<Stamp[][]>([]);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (
        event.storageArea !== localStorage ||
        (event.key !== storageKey && event.key !== null)
      )
        return;
      const latest = localStorage.getItem(storageKey) ?? "[]";
      if (latest === JSON.stringify(stamps)) return;
      setStamps(JSON.parse(latest));
      setHistory([]);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [storageKey, stamps]);

  function save(edit: SceneryEdit) {
    const commit = () => {
      const latest = localStorage.getItem(storageKey) ?? "[]";
      const result = updateScenery(stamps, history, latest, edit);
      if (result.conflict) onNotify("素材已在其他页面更新，请重新操作", true);
      else localStorage.setItem(storageKey, JSON.stringify(result.stamps));
      setStamps(result.stamps);
      setHistory(result.history);
    };
    const failed = () => onNotify("无法保存素材，请检查浏览器存储空间", true);
    if (navigator.locks)
      void navigator.locks.request(storageKey, commit).catch(failed);
    else {
      try {
        commit();
      } catch {
        failed();
      }
    }
  }
  function decorate(day: number, y: number, flag?: number) {
    if (!tool) return;
    if (tool === "erase") {
      const host = viewport.current!;
      const S = host.clientWidth / span,
        H = host.clientHeight - axisHeight;
      const hit = layoutStamps(stamps, flags, base + offset.current, S, H)
        .reverse()
        .find(
          (item) =>
            (flag != null && "flag" in item && item.flag === flag) ||
            (Math.abs((day - item.day) * S) <= 60 * item.scale &&
              Math.abs(y * H - item.y + 23 * item.scale) <= 35 * item.scale),
        );
      if (hit) save({ type: "erase", index: hit.index });
      return;
    }
    const style = {
      piece: tool,
      size,
      season: season < 0 ? undefined : season,
    };
    const next: Stamp =
      flag == null ? { ...style, day, y } : { ...style, flag };
    save({ type: "place", stamp: next });
  }
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLSpanElement>(null);
  const buffer = useRef({ left: 0, hits: [] as Hit[] });
  const drag = useRef<{ start: number; left: number; moved: boolean } | null>(
    null,
  );
  const [today, setToday] = useState(() => beijingDate());
  const [view, commitView] = useState(() =>
    home(window.innerWidth < 600 ? 180 : 365),
  );
  const [cursor, setCursor] = useState<MapPoint | null>(null);
  const [hover, setHover] = useState("");
  const { span, preview } = view;
  const base = dayNumber(today);
  // During a pan the live left edge moves independently of the React controls.
  const offset = useRef(view.left);
  function setView(next: typeof view) {
    offset.current = next.left;
    commitView(next);
  }
  const focus = base + preview;

  useEffect(() => {
    const sync = () => setToday(beijingDate());
    const id = setInterval(sync, 30000);
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", sync);
    };
  }, []);

  useLayoutEffect(() => {
    const el = canvas.current!;
    const host = viewport.current!;
    const c = el.getContext("2d")!;
    let w = 0,
      h = 0,
      center = 0,
      anchor = 0;
    function render(scroll: number) {
      const pad = Math.ceil(w / 2);
      const width = w + 2 * pad;
      const ratio = Math.min(devicePixelRatio, 2);
      const left = Math.round(scroll) - pad;
      el.style.left = left + "px";
      el.style.width = width + "px";
      if (
        el.width !== Math.round(width * ratio) ||
        el.height !== Math.round(h * ratio)
      ) {
        el.width = Math.round(width * ratio);
        el.height = Math.round(h * ratio);
      }
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      const hits = paintMap(
        c,
        width,
        h - axisHeight,
        base + anchor + ((left - center) * span) / w,
        (width * span) / w,
        focus,
        !!preview,
        dark,
        flags,
        span,
        stamps,
      );
      buffer.current = { left, hits };
    }
    function reset() {
      w = host.clientWidth;
      h = host.clientHeight;
      if (!w || h <= axisHeight) return;
      anchor = offset.current;
      center = (host.scrollWidth - w) / 2;
      host.scrollLeft = center;
      render(center);
    }
    // Native scrolling moves the pixels. Refill while there's still room to coast.
    function scroll() {
      if (!w || !host.clientWidth) return;
      const x = host.scrollLeft;
      offset.current = anchor + ((x - center) * span) / w;
      if (Math.abs(x - center) >= center - w * 2) reset();
      else if (Math.abs(x - buffer.current.left - Math.ceil(w / 2)) >= w / 3)
        render(x);
    }
    reset();
    const observer = new ResizeObserver(() => {
      if (w !== host.clientWidth || h !== host.clientHeight) reset();
    });
    observer.observe(host);
    host.addEventListener("scroll", scroll);
    return () => {
      host.removeEventListener("scroll", scroll);
      observer.disconnect();
    };
  }, [view, base, focus, dark, flags, stamps]);

  function zoom(direction: number, ratio?: number) {
    setCursor(null);
    const left = offset.current;
    const marker = (preview - left) / span;
    const pivot = ratio ?? (marker >= 0 && marker <= 1 ? marker : 0.5);
    const next = zoomAt(left, span, direction, pivot);
    if (next.span !== span) setView({ ...next, preview });
  }
  const wheelTime = useRef(-Infinity);
  useEffect(() => {
    const el = viewport.current!;
    let lastEvent = -Infinity;
    let horizontal = false;
    let vertical = 0;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey) return;
      // Ignore diagonal drift and the vertical tail of trackpad inertia.
      if (e.timeStamp - lastEvent >= 150) {
        horizontal = false;
        vertical = 0;
        setCursor(null);
        setHover("");
      }
      lastEvent = e.timeStamp;
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) horizontal = true;
      if (horizontal) return;
      vertical += e.deltaY;
      if (e.deltaMode === 0 && Math.abs(vertical) < 8) return;
      vertical = 0;
      if (e.timeStamp - wheelTime.current > 220) {
        wheelTime.current = e.timeStamp;
        zoom(
          Math.sign(e.deltaY),
          (e.clientX - el.getBoundingClientRect().left) / el.clientWidth,
        );
      }
    }
    el.addEventListener("wheel", wheel, { passive: true });
    return () => el.removeEventListener("wheel", wheel);
  }, [view]);

  function position(e: PointerEvent) {
    const rect = surface.current!.getBoundingClientRect();
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    return {
      x: x + viewport.current!.scrollLeft - buffer.current.left,
      y,
      point: mapPoint(
        base + offset.current,
        span,
        x / rect.width,
        y / (rect.height - axisHeight),
      ),
    };
  }
  function place(point: MapPoint) {
    if (point.targetOn < beijingDate()) {
      onNotify("过去的日期只能回顾，请选择今天或未来");
      return;
    }
    setCursor(null);
    setHover("");
    onPlace(point);
  }
  function pan(direction: number) {
    setCursor(null);
    setView({ ...view, left: offset.current + (direction * span) / 2 });
  }
  const defaultPoint = { targetOn: isoDate(focus), y: 0.62 };
  return (
    <>
      <header className="map-heading">
        <h1>人生地图</h1>
        <div className="map-tools">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setCursor(null);
              setView(home(span));
            }}
          >
            回到今天
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setCursor(null);
              setView(home(span, preview + 30));
            }}
          >
            快进 30 天
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              onTool(null);
              if (placing) onCancel();
              else {
                setView(home(span, preview));
                place(defaultPoint);
              }
            }}
          >
            {placing ? (
              "取消移动"
            ) : (
              <>
                <FlagTriangleRight />
                插旗
              </>
            )}
          </Button>
        </div>
      </header>
      {tool && (
        <div className="scenery-tools" role="group" aria-label="布置山景">
          <Button size="sm" variant="outline" onClick={onLibrary}>
            换素材
          </Button>
          {tool === "erase" ? (
            <span>点击要擦除的素材</span>
          ) : (
            <>
              <strong>{pieces[tool].label}</strong>
              <SelectField
                className="w-20"
                size="sm"
                aria-label="素材大小"
                items={[
                  { value: 1, label: "小" },
                  { value: 1.5, label: "中" },
                  { value: 2.2, label: "大" },
                ]}
                value={size}
                onValueChange={setSize}
              />
              <SelectField
                aria-label="素材季节"
                size="sm"
                className="w-28"
                items={seasons}
                value={season}
                onValueChange={setSeason}
              />
              <span>点旗跟随，点空白处固定</span>
              <Button size="sm" variant="ghost" onClick={() => onTool("erase")}>
                擦除
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={!history.length}
            onClick={() => save({ type: "undo" })}
          >
            撤销
          </Button>
          <Button size="sm" onClick={() => onTool(null)}>
            完成布置
          </Button>
        </div>
      )}
      <button
        type="button"
        ref={surface}
        className="map-surface"
        disabled={busy}
        aria-label={
          tool ? "布置地图素材" : placing ? "移动小旗" : "在地图上插旗"
        }
        aria-description="左右键选择日期，上下键选择高度，回车确认，Esc 取消"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            onTool(null);
            onCancel();
            setCursor(null);
            return;
          }
          const dx =
            Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
          const dy =
            Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
          if (!dx && !dy) return;
          e.preventDefault();
          const start = cursor ?? defaultPoint;
          const d = Math.max(base, dayNumber(start.targetOn) + dx);
          setCursor({
            targetOn: isoDate(d),
            y: clamp(start.y + dy * 0.05, 0.21, 0.86),
          });
          const left = base + offset.current;
          if (d < left || d > left + span)
            setView({ ...view, left: d - base - span / 3 });
          else if (view.left !== offset.current)
            setView({ ...view, left: offset.current });
        }}
        onClick={(e) => {
          if (e.detail !== 0) return;
          const point = cursor ?? defaultPoint;
          if (tool)
            decorate(
              dayNumber(point.targetOn),
              point.y,
              flags.find(
                (f) =>
                  f.targetOn === point.targetOn &&
                  Math.abs(f.y - point.y) < 0.04,
              )?.id,
            );
          else place(point);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if (e.pointerType !== "touch")
            e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            start: e.clientX,
            left: viewport.current!.scrollLeft,
            moved: false,
          };
          setCursor(null);
        }}
        onPointerMove={(e) => {
          const active = drag.current;
          if (active) {
            const distance = e.clientX - active.start;
            if (Math.abs(distance) > 4 || active.moved) {
              active.moved = true;
              setHover("");
              if (e.pointerType !== "touch")
                viewport.current!.scrollLeft = active.left - distance;
            }
          } else setHover(position(e).point.targetOn);
        }}
        onPointerLeave={() => setHover("")}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onPointerUp={(e) => {
          const active = drag.current;
          drag.current = null;
          if (!active || active.moved) return;
          const { x, y, point } = position(e);
          const hit = [...buffer.current.hits]
            .reverse()
            .find(
              (h) =>
                ((x - h.x) * h.dir >= -6 &&
                  (x - h.x) * h.dir < 30 &&
                  y >= h.y - 36 &&
                  y <= h.y + 5) ||
                (Math.abs(h.bx - x) < h.w / 2 && Math.abs(h.by - y) < 13),
            );
          if (tool) {
            const rect = surface.current!.getBoundingClientRect();
            if (y >= 0 && y < rect.height - axisHeight)
              decorate(
                base +
                  offset.current +
                  (span * (e.clientX - rect.left)) / rect.width,
                y / (rect.height - axisHeight),
                hit?.id,
              );
          } else if (hit && !placing) onSelect(hit.id);
          else place(point);
        }}
      >
        <span ref={viewport} className="map-viewport" aria-hidden="true">
          <canvas ref={canvas} />
        </span>
        {cursor && (
          <FlagTriangleRight
            className="map-cursor"
            style={{
              left:
                ((dayNumber(cursor.targetOn) - base - view.left) / span) * 100 +
                "%",
              top: "calc((100% - " + axisHeight + "px) * " + cursor.y + ")",
            }}
          />
        )}
      </button>
      <div className="map-caption">
        <span role="status">
          {cursor?.targetOn ||
            hover ||
            (preview ? "预演 " : "今天 ") + isoDate(focus)}{" "}
          ·{" "}
          {tool
            ? "素材保存在本机"
            : placing
              ? "点击画卷选择新位置"
              : hover && hover < today
                ? "回顾"
                : flags.length
                  ? flags.length + " 面旗"
                  : "点击今天或未来插下第一面旗"}
        </span>
        <div className="map-zoom" role="group" aria-label="时间范围">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="向前浏览"
            onClick={() => pan(-1)}
          >
            <ArrowLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="缩小地图"
            disabled={span === 365}
            onClick={() => zoom(1)}
          >
            <Minus />
          </Button>
          <span>{span === 365 ? "一年" : span + " 天"}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="放大地图"
            disabled={span === 30}
            onClick={() => zoom(-1)}
          >
            <Plus />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="向后浏览"
            onClick={() => pan(1)}
          >
            <ArrowRight />
          </Button>
        </div>
      </div>
    </>
  );
}
