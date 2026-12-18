import { createPortal } from "react-dom";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { diaryDays, diaryMonths } from "./diaryMonths";
import DiaryMovement from "./DiaryMovement";
import WatchMovement from "./WatchMovement";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ApiError, request } from "./api";
import type { DiaryDateCount } from "../../shared/contracts";
import "./diary-dial.css";

function DialRing({
  desktop,
  unit,
  position,
  valueAt,
  counts,
  selected,
  onSelect,
}: {
  desktop: boolean;
  unit: "月" | "日";
  position: number;
  valueAt: (position: number) => string;
  counts: Map<string, number>;
  selected: string;
  onSelect: (date: string) => void;
}) {
  const dial = useRef<HTMLDivElement>(null);
  const byDay = unit === "日";
  const slots = desktop ? (byDay ? 120 : 72) : byDay ? 24 : 12;
  const radius = desktop ? (byDay ? 972 : 914) : byDay ? 306 : 215;
  const visible = byDay ? 4 : 2;
  const step = 360 / slots;
  const selectedButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (dial.current?.querySelector(".diary-dial-value:focus"))
      selectedButton.current?.focus({ preventScroll: true });
  }, [position]);
  const drag = useRef({ start: 0, origin: 0, moved: false });
  function moveTo(target: number) {
    if (target !== position) onSelect(valueAt(target));
  }
  function axis(e: React.PointerEvent<HTMLDivElement>) {
    return desktop ? e.clientY : e.clientX;
  }
  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.removeAttribute("data-dragging");
    e.currentTarget.style.removeProperty("--offset");
  }
  useEffect(() => {
    const el = dial.current!;
    let distance = 0;
    let last = 0;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      if (e.timeStamp - last > 180) distance = 0;
      last = e.timeStamp;
      distance += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
      if (Math.abs(distance) >= 80) {
        moveTo(position + Math.sign(distance));
        distance = 0;
      }
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [position, onSelect]);

  return (
    <div
      className="watch-ring"
      data-ring={unit}
      ref={dial}
      style={
        {
          "--step": `${step}deg`,
          "--rotation": `${-position * step}deg`,
        } as CSSProperties
      }
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        drag.current = { start: axis(e), origin: position, moved: false };
        (e.target as Element).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (
          !e.isPrimary ||
          !(e.target as Element).hasPointerCapture(e.pointerId)
        )
          return;
        const el = e.currentTarget;
        const state = drag.current;
        const distance = state.start - axis(e);
        if (!state.moved && Math.abs(distance) < 5) return;
        if (!state.moved) el.setPointerCapture(e.pointerId);
        state.moved = true;
        el.dataset.dragging = "true";
        const target =
          state.origin +
          distance /
            (Math.max(el.clientWidth, el.clientHeight) * (byDay ? 0.08 : 0.14));
        const snapped = Math.round(target);
        moveTo(snapped);
        el.style.setProperty("--offset", `${(snapped - target) * step}deg`);
      }}
      onLostPointerCapture={(e) => {
        if (e.target === e.currentTarget) endDrag(e);
      }}
      onClickCapture={(e) => {
        if (e.detail && drag.current.moved) e.stopPropagation();
      }}
      role="group"
      aria-label={byDay ? "按日期浏览" : "按月份浏览"}
      onKeyDown={(e) => {
        if (
          ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].includes(e.key)
        ) {
          e.preventDefault();
          const delta = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1;
          moveTo(position + delta);
          selectedButton.current?.focus({ preventScroll: true });
        }
      }}
    >
      {byDay && <DiaryMovement desktop={desktop} />}
      <WatchMovement desktop={desktop} radius={radius} slots={slots} />
      <div className="dial-numbers">
        {Array.from({ length: visible * 2 + 3 }, (_, i) => {
          const delta = i - visible - 1;
          const target = position + delta;
          const value = valueAt(target);
          const n = Number(value.slice(-2));
          const count = counts.get(value) ?? 0;
          const label =
            value.slice(0, 4) +
            "年" +
            Number(value.slice(5, 7)) +
            "月" +
            (byDay ? n + "日" : "") +
            "，" +
            count +
            " 篇";
          const active = byDay
            ? value === selected
            : value === selected.slice(0, 7);
          return (
            <button
              key={target}
              type="button"
              className="diary-dial-value"
              ref={delta === 0 ? selectedButton : null}
              style={{ "--angle": `${target * step}deg` } as CSSProperties}
              aria-hidden={Math.abs(delta) > visible}
              aria-label={label}
              title={label}
              tabIndex={delta === 0 ? 0 : -1}
              aria-pressed={active}
              data-filled={count > 0}
              onClick={() =>
                onSelect(active && byDay ? value.slice(0, 7) : value)
              }
            >
              <span>
                {String(n).padStart(2, "0")}
                {delta === 0 && <small>{unit}</small>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function DiaryDateDial({
  sidebar,
  filter,
  today,
  active,
  onSelect,
  onUnauthorized,
}: {
  sidebar: { container: HTMLElement; monthPicker: ReactNode } | null;
  filter: string | null;
  today: string;
  active: boolean;
  onSelect: (date: string) => void;
  onUnauthorized: () => void;
}) {
  const [entries, setEntries] = useState<DiaryDateCount[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    void request<DiaryDateCount[]>("/api/diary/dates", { signal })
      .then((data) => {
        if (signal.aborted) return;
        setEntries(data);
        setFailed(false);
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setFailed(true);
      });
    return () => controller.abort();
  }, [active, today, onUnauthorized]);
  const dates = entries.map((item) => item.date);
  const selected = filter ?? (dates[0] ?? today).slice(0, 7);
  const desktop = useMediaQuery("(width > 1050px)", { noSsr: true });
  const year = selected.slice(0, 4);
  const month = selected.slice(0, 7);
  const day =
    selected.length > 7
      ? selected
      : (dates.find((d) => d.startsWith(month)) ?? month + "-01");
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))];
  const previousYear = years.find((y) => y < year);
  const nextYear = [...years].reverse().find((y) => y > year);
  const counts = new Map<string, number>();
  for (const { date, count } of entries) {
    for (const key of [date.slice(0, 4), date.slice(0, 7), date])
      counts.set(key, (counts.get(key) ?? 0) + count);
  }
  function changeYear(next: string | undefined) {
    if (!next) return;
    const first = dates.find((d) => d.startsWith(next));
    if (first) onSelect(first.slice(0, 7));
  }
  const yearNav = (
    <div className="diary-year">
      {(previousYear || nextYear) && (
        <button
          type="button"
          disabled={!previousYear}
          aria-label="上一个有日记的年份"
          onClick={() => changeYear(previousYear)}
        >
          <ChevronLeft size={16} />
        </button>
      )}
      <span>
        {sidebar
          ? failed
            ? "篇数读取失败"
            : `${filter ? "全年" : year + " 年"} · ${counts.get(year) ?? 0} 篇`
          : year}
      </span>
      {(previousYear || nextYear) && (
        <button
          type="button"
          disabled={!nextYear}
          aria-label="下一个有日记的年份"
          onClick={() => changeYear(nextYear)}
        >
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  );
  const shared = { desktop, counts, selected: filter ?? "", onSelect };
  return (
    <div className="diary-dial">
      <div className="watch-case">
        <DialRing
          {...shared}
          unit="日"
          position={diaryDays.index(day)}
          valueAt={diaryDays.valueAt}
        />
        <DialRing
          {...shared}
          unit="月"
          position={diaryMonths.index(month)}
          valueAt={diaryMonths.valueAt}
        />
        {sidebar
          ? createPortal(
              <>
                {sidebar.monthPicker}
                {yearNav}
              </>,
              sidebar.container,
            )
          : yearNav}
      </div>
    </div>
  );
}
