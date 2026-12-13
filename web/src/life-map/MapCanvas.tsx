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
  dark,
  map: { flags },
  placing,
  busy,
  onSelect,
  onCancel,
  onPlace,
  onNotify,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLButtonElement>(null);
  const buffer = useRef({ width: 0, origin: 0, shift: 0, hits: [] as Hit[] });
  const frame = useRef(0);
  const repaint = useRef<() => void>(null);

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
    const host = surface.current!;
    const c = el.getContext("2d")!;
    function render() {
      const w = host.clientWidth,
        h = host.clientHeight;
      if (!w || h <= axisHeight) return;
      const ratio = Math.min(devicePixelRatio, 2);
      // One screen plus a quarter-screen on each side, independent of timeline length.
      const pad = Math.ceil(w / 4);
      const width = w + 2 * pad;
      el.style.width = width + "px";
      if (
        el.width !== Math.round(width * ratio) ||
        el.height !== Math.round(h * ratio)
      ) {
        el.width = Math.round(width * ratio);
        el.height = Math.round(h * ratio);
      }
      const origin = offset.current - (pad * span) / w;
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      const hits = paintMap(
        c,
        width,
        h - axisHeight,
        base + origin,
        (width * span) / w,
        focus,
        !!preview,
        dark,
        flags,
        span,
      );
      buffer.current = { width: w, origin, shift: pad, hits };
      el.style.transform = `translate3d(${-pad}px,0,0)`;
    }
    repaint.current = render;
    render();
    const observer = new ResizeObserver(() => {
      if (
        host.clientWidth !== buffer.current.width ||
        Math.round(host.clientHeight * Math.min(devicePixelRatio, 2)) !==
          el.height
      )
        render();
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [view, base, focus, dark, flags]);

  // Consume the most recent drag position or the sum of all trackpad deltas once per frame.
  function slideTo(next: number) {
    offset.current = next;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const cache = buffer.current;
      const shift = ((offset.current - cache.origin) * cache.width) / span;
      if (shift < 0 || shift > 2 * Math.ceil(cache.width / 4)) {
        repaint.current!();
        return;
      }
      cache.shift = shift;
      canvas.current!.style.transform = `translate3d(${-shift}px,0,0)`;
    });
  }
  useLayoutEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [view],
  );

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
    const el = surface.current!;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        setCursor(null);
        slideTo(offset.current + (span * e.deltaX) / buffer.current.width);
      } else if (e.deltaY && e.timeStamp - wheelTime.current > 220) {
        wheelTime.current = e.timeStamp;
        zoom(
          Math.sign(e.deltaY),
          (e.clientX - el.getBoundingClientRect().left) / el.clientWidth,
        );
      }
      setHover("");
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [view]);

  function position(e: PointerEvent) {
    const rect = surface.current!.getBoundingClientRect();
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    return {
      x: x + buffer.current.shift,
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
          if (e.detail === 0) place(cursor ?? defaultPoint);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            start: e.clientX,
            left: offset.current,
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
              slideTo(active.left - (distance * span) / buffer.current.width);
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
        <span className="map-viewport" aria-hidden="true">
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
          {placing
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
