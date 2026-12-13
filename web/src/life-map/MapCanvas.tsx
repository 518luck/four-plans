import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import {
  BookOpen,
  Check,
  Flag,
  Minus,
  MousePointerClick,
  Plus,
  Scan,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LifeMap, LifeMapFlag, MapPoint } from "../../../shared/contracts";
import { mapPoint, markerPoint, pointStyle, routePath } from "./geometry";
import { paintings } from "./MapArt";

export type Placement = "new" | LifeMapFlag | null;

type Props = {
  map: LifeMap;
  placing: Placement;
  busy: boolean;
  onCancel: () => void;
  onSelect: (id: number) => void;
  onPlace: (point: MapPoint) => void;
};

const scales = [1, 1.5, 2, 3];

function pointerPoint(event: MouseEvent<HTMLButtonElement>) {
  const { left, top, width, height } =
    event.currentTarget.getBoundingClientRect();
  return mapPoint(
    (event.clientX - left) / width,
    (event.clientY - top) / height,
  );
}

export default function MapCanvas({
  map,
  placing,
  busy,
  onCancel,
  onSelect,
  onPlace,
}: Props) {
  const { flags, scene } = map;
  const { image, name, start, end, Pennant, Destination } = paintings[scene];
  const [cursor, setCursor] = useState<MapPoint | null>(null);
  const [zoom, setZoom] = useState(0);
  const [width, setWidth] = useState(960);
  const viewport = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLButtonElement>(null);
  const cursorMarker = useRef<HTMLSpanElement>(null);
  const center = useRef({ x: 0.5, y: 0.5 });
  const empty = flags.length === 0 && !placing;
  const completed = flags.filter((flag) => flag.completedOn).length;
  const points = flags.map((flag) => markerPoint(flag, width));
  const path = empty
    ? `M ${start.x * 1600} ${start.y * 900} C 730 730 547 295 876 386 S ${end.x * 1600 - 150} 105 ${end.x * 1600} ${end.y * 900}`
    : routePath(points);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(entry.contentRect.width);
    });
    observer.observe(surface.current!);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (placing) {
      setCursor(placing === "new" ? start : placing);
      surface.current?.focus({ preventScroll: true });
      viewport.current?.scrollIntoView({ block: "nearest" });
    } else setCursor(null);
  }, [placing, start]);

  useLayoutEffect(() => {
    if (cursor && surface.current?.matches(":focus-visible"))
      cursorMarker.current?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
  }, [cursor]);

  function changeZoom(level: number) {
    const el = viewport.current!;
    center.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    };
    setZoom(level);
  }
  useLayoutEffect(() => {
    const el = viewport.current!;
    el.scrollLeft = center.current.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = center.current.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);

  function moveCursor(event: KeyboardEvent) {
    if (event.key === "Escape") {
      setCursor(null);
      onCancel();
      return;
    }
    const dx =
      Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const dy =
      Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    if (!dx && !dy) return;
    event.preventDefault();
    const point = cursor ?? start;
    setCursor(mapPoint(point.x + dx * 0.025, point.y + dy * 0.04));
  }

  return (
    <>
      <div
        className="map-frame"
        data-scene={scene}
        data-placing={Boolean(placing)}
      >
        <div className="map-viewport" ref={viewport}>
          <div
            className="map-canvas"
            style={{ width: scales[zoom] * 100 + "%" }}
          >
            <img
              className="map-painting"
              src={image}
              alt={name}
              draggable={false}
            />
            <button
              type="button"
              className="map-surface"
              ref={surface}
              aria-label={
                placing && placing !== "new"
                  ? "选择小旗的新位置"
                  : "在地图上插旗"
              }
              aria-description="用方向键选择位置，按回车确认，按 Esc 取消。"
              disabled={busy}
              onKeyDown={moveCursor}
              onPointerMove={(event) => {
                if (placing && event.pointerType === "mouse")
                  setCursor(pointerPoint(event));
              }}
              onClick={(event) => {
                onPlace(
                  event.detail === 0 ? (cursor ?? start) : pointerPoint(event),
                );
                setCursor(null);
              }}
            />
            <svg
              className="map-trail"
              viewBox="0 0 1600 900"
              fill="none"
              aria-hidden="true"
            >
              <path d={path} className="map-trail-edge" />
              <path d={path} className="map-trail-ink" />
            </svg>
            {empty && (
              <>
                <span
                  className="map-treasure"
                  style={pointStyle(end)}
                  aria-hidden="true"
                >
                  <Destination />
                </span>
                <button
                  type="button"
                  className="map-pin map-first"
                  style={pointStyle(start)}
                  disabled={busy}
                  onClick={() => onPlace(start)}
                >
                  <Pennant />
                  <span className="map-label">
                    <Plus /> 插下第一面小旗
                  </span>
                </button>
              </>
            )}
            {flags.map((flag, i) => (
              <button
                key={flag.id}
                type="button"
                className="map-pin"
                data-reached={Boolean(flag.completedOn)}
                data-edge={
                  flag.x < 0.24
                    ? "left"
                    : flag.x > 0.76 || (flag.y > 0.82 && flag.x > 0.5)
                      ? "right"
                      : undefined
                }
                data-bottom={flag.y > 0.82}
                aria-label={`${flag.title}，${flag.completedOn ? flag.completedOn + " 已达成" : "待达成"}${flag.diaryId ? "，已引用日记" : ""}`}
                title={flag.title}
                style={pointStyle(points[i])}
                disabled={busy || !!placing}
                onClick={() => onSelect(flag.id)}
              >
                <Pennant reached={Boolean(flag.completedOn)} />
                <span className="map-label">
                  {flag.completedOn && <Check />}
                  <span>{flag.title}</span>
                  {flag.diaryId && <BookOpen />}
                  <b>{i + 1}</b>
                </span>
              </button>
            ))}
            {cursor && (
              <span
                ref={cursorMarker}
                className="map-pin map-cursor"
                aria-hidden="true"
                data-edge={cursor.x > 0.76 ? "right" : undefined}
                style={pointStyle(markerPoint(cursor, width))}
              >
                <Pennant
                  reached={
                    !!placing && placing !== "new" && !!placing.completedOn
                  }
                />
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="map-caption">
        {placing ? (
          <p role="status">
            <MousePointerClick />
            {placing === "new"
              ? "点击画卷，选择插旗位置"
              : "点击画卷，移动这面小旗"}
          </p>
        ) : empty ? (
          <p>
            <MousePointerClick />
            轻点画卷插旗，达成目标后可以引用日记
          </p>
        ) : (
          <div className="map-counts">
            <span>
              <Flag /> 待达成 <strong>{flags.length - completed}</strong>
            </span>
            <span>
              <Trophy /> 已达成 <strong>{completed}</strong>
            </span>
            <span>
              <BookOpen /> 已引用日记{" "}
              <strong>{flags.filter((f) => f.diaryId).length}</strong>
            </span>
          </div>
        )}
        <div role="group" aria-label="地图缩放" className="map-zoom">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="缩小地图"
            disabled={zoom === 0}
            onClick={() => changeZoom(zoom - 1)}
          >
            <Minus />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="恢复全图"
            title="恢复全图"
            disabled={zoom === 0}
            onClick={() => changeZoom(0)}
          >
            <Scan />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="放大地图"
            disabled={zoom === scales.length - 1}
            onClick={() => changeZoom(zoom + 1)}
          >
            <Plus />
          </Button>
        </div>
      </div>
    </>
  );
}
