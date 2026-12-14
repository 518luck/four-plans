import { festivalsOn } from "./festivals";
import type { Almanac } from "../../../shared/pmo";
import { almanacDay, calendarLabels } from "./almanac";
import DatePicker from "../DatePicker";
import { placeTimeline } from "./placeTimeline";
import SkyLayer from "./SkyLayer";
import { useDisabledScenery } from "./useDisabledScenery";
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
  MapPin,
  Minus,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  LifeMap,
  LifeMapFlag,
  LifeMapPlace,
  MapPoint,
} from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";
import { axisHeight, paintMap, type Hit } from "./paintMap";
import {
  bufferLeft,
  clamp,
  dayNumber,
  isoDate,
  mapPoint,
  zoomAt,
} from "./geometry";

type Props = {
  username: string;
  dark: boolean;
  map: LifeMap;
  almanac: Almanac;
  jump?: { date: string };
  days: ReadonlyMap<string, LifeMapFlag[]>;
  onDateChange: (date: string | null, filter: boolean) => void;
  onCalendar: (date: string) => void;
  onPlaces: () => void;
  onEditPlace: (place: LifeMapPlace) => void;
  placing: LifeMapFlag | null;
  busy: boolean;
  onSelect: (id: number) => void;
  onCancel: () => void;
  onPlace: (point: MapPoint) => void;
  onNotify: (text: string, error?: boolean) => void;
};

function home(span: number, base: number, date: string | null = null) {
  return { span, left: (date ? dayNumber(date) - base : 0) - span / 3, date };
}
export default function MapCanvas({
  username,
  dark,
  map: { flags, places, festivals },
  jump,
  almanac,
  days,
  onDateChange,
  onPlaces,
  onCalendar,
  onEditPlace,
  placing,
  busy,
  onSelect,
  onCancel,
  onPlace,
  onNotify,
}: Props) {
  const disabledPieces = useDisabledScenery(username);
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLSpanElement>(null);
  const buffer = useRef({ left: 0, hits: [] as Hit[] });
  const drag = useRef<{ start: number; left: number; moved: boolean } | null>(
    null,
  );
  const [today, setToday] = useState(() => beijingDate());
  const base = dayNumber(today);
  const [view, commitView] = useState(() =>
    home(window.innerWidth < 600 ? 180 : 365, base),
  );
  const [cursor, setCursor] = useState<MapPoint | null>(null);
  const [hover, setHover] = useState("");
  const { span, date } = view;
  const focus = date ? dayNumber(date) : base;
  const focusLabel = focus === base ? "今天" : focus < base ? "回顾" : "预演";
  // During a pan the live left edge moves independently of the React controls.
  const offset = useRef(view.left);
  function setView(next: typeof view) {
    offset.current = next.left;
    commitView(next);
  }
  const [windowRange, setWindowRange] = useState({ left: 0, width: 0 });
  const hasPlaces = places.length > 0;
  const browsing =
    hasPlaces &&
    windowRange.width > 0 &&
    (focus < windowRange.left || focus >= windowRange.left + span);
  const segments = placeTimeline(
    places,
    windowRange.left,
    span,
    windowRange.width,
  );
  useLayoutEffect(() => {
    if (!jump) return;
    setCursor(null);
    setHover("");
    setView(home(30, dayNumber(beijingDate()), jump.date));
  }, [jump]);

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
    const background = getComputedStyle(host).getPropertyValue(
      "--workspace-background",
    );
    let w = 0,
      h = 0,
      center = 0,
      anchor = 0;
    function render(left: number) {
      const width = w * 2;
      const ratio = Math.min(devicePixelRatio, 2);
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
        focusLabel,
        dark,
        flags,
        span,
        background,
        places,
        disabledPieces,
        festivals,
        almanac,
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
      render(bufferLeft(center, w));
      if (hasPlaces) setWindowRange({ left: base + anchor, width: w });
    }
    // Native scrolling moves the pixels. Refill while there's still room to coast.
    function scroll() {
      if (!w || !host.clientWidth) return;
      const x = host.scrollLeft;
      offset.current = anchor + ((x - center) * span) / w;
      if (hasPlaces) setWindowRange({ left: base + offset.current, width: w });
      if (Math.abs(x - center) >= center - w * 2) reset();
      else {
        const left = bufferLeft(x, w, buffer.current.left);
        if (left !== buffer.current.left) render(left);
      }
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
  }, [
    view,
    base,
    focus,
    focusLabel,
    dark,
    flags,
    disabledPieces,
    places,
    festivals,
    almanac,
  ]);

  function zoom(direction: number, ratio?: number) {
    setCursor(null);
    const left = offset.current;
    const marker = (focus - base - left) / span;
    const pivot = ratio ?? (marker >= 0 && marker <= 1 ? marker : 0.5);
    const next = zoomAt(left, span, direction, pivot);
    if (next.span !== span) setView({ ...next, date });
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
  }, [view, base]);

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
  function goToDay(next: string | null, filter = false) {
    setCursor(null);
    setHover("");
    setView(home(filter ? 30 : span, base, next));
    onDateChange(next, filter);
  }
  const defaultPoint = { targetOn: date ?? today, y: 0.62 };
  const pointedDay = cursor?.targetOn || hover;
  const captionDay = pointedDay || (!browsing && date);
  const count = captionDay ? (days.get(captionDay)?.length ?? 0) : flags.length;
  const festivalNames = (day: string) =>
    calendarLabels(
      almanacDay(day, almanac),
      festivalsOn(festivals, day).map((item) => item.name),
    ).join("、");
  const holiday =
    !browsing || pointedDay
      ? festivalNames(pointedDay || defaultPoint.targetOn)
      : "";
  return (
    <>
      <header className="map-heading">
        <div className="flex flex-wrap items-center gap-x-3">
          <h1>人生地图</h1>
          <DatePicker
            button
            label="地图日期"
            value={defaultPoint.targetOn}
            disabled={busy}
            panelAction={{
              label: "节日日历",
              onClick: () => onCalendar(defaultPoint.targetOn),
            }}
            dayNote={(day) => {
              const count = days.get(day)?.length;
              return (
                [festivalNames(day), count && count + " 面旗"]
                  .filter(Boolean)
                  .join(" · ") || undefined
              );
            }}
            onChange={(next) => goToDay(next, true)}
          />
        </div>
        <div className="map-tools">
          <Button
            size="sm"
            variant="outline"
            onClick={onPlaces}
            disabled={busy}
          >
            <MapPin data-icon="inline-start" />
            我的地点
          </Button>
          <Button variant="outline" size="sm" onClick={() => goToDay(null)}>
            回到今天
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => goToDay(isoDate(focus + 30))}
          >
            快进 30 天
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              if (placing) onCancel();
              else {
                setView(home(span, base, date));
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
      <button
        type="button"
        ref={surface}
        className="map-surface"
        disabled={busy}
        aria-label={placing ? "移动小旗" : "在地图上插旗"}
        aria-description="左右键选择日期，上下键选择高度，回车确认，Esc 取消"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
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
          place(point);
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
          if (hit && !placing) onSelect(hit.id);
          else place(point);
        }}
      >
        <SkyLayer
          viewport={viewport}
          dark={dark}
          disabled={disabledPieces}
          festivals={festivals}
          offset={offset}
          base={base}
          span={span}
        />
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
      {hasPlaces && (
        <div
          className="relative"
          role="group"
          aria-label="地点时间轴"
          style={{
            height: Math.max(1, ...segments.map((s) => s.row + 1)) * 36,
          }}
        >
          {segments.map(({ place, x, width, row, from, to }) => {
            const label =
              place.kind +
              " · " +
              place.name +
              " " +
              place.startOn +
              " 至 " +
              (place.endOn ?? "持续中");
            return (
              <Button
                variant="ghost"
                size="sm"
                className="place-segment"
                disabled={busy || !!placing}
                key={place.id}
                title={label}
                aria-label={label}
                style={{ left: x, width, top: row * 36 }}
                onClick={() => onEditPlace(place)}
              >
                <span
                  className="absolute top-0 h-0.5 min-w-px rounded-full bg-current opacity-40"
                  style={{ left: from, width: to - from }}
                />
                <MapPin data-icon="inline-start" />
                <span className="truncate">
                  {place.name.split(" · ").at(-1)} · {place.kind}
                </span>
              </Button>
            );
          })}
        </div>
      )}
      <div className="map-caption">
        <span role="status" className="wrap-anywhere">
          {pointedDay ||
            (browsing
              ? isoDate(windowRange.left) +
                " 至 " +
                isoDate(windowRange.left + span - 1)
              : focusLabel + " " + defaultPoint.targetOn)}{" "}
          · {holiday && <span className="festival-name">{holiday} · </span>}
          {placing
            ? "点击画卷选择新位置"
            : pointedDay && pointedDay < today
              ? "回顾 · " + count + " 面旗"
              : browsing && !pointedDay
                ? windowRange.left + span <= base
                  ? "回顾"
                  : "浏览中"
                : flags.length || captionDay
                  ? (captionDay ? "当日 " : "共 ") + count + " 面旗"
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
