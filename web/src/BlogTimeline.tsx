import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { blogDays, blogMonths } from "./blogMonths";
import WatchMovement from "./WatchMovement";
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { beijingDate } from "../../shared/planDates.mts";
import type { BlogSummary } from "../../shared/contracts";
import { taskMarkdownText } from "./taskMarkdown";

const weekday = new Intl.DateTimeFormat("zh-CN", {
  weekday: "short",
  timeZone: "Asia/Shanghai",
});

function DialRing({
  desktop,
  unit,
  position,
  clamp,
  valueAt,
  counts,
  selected,
  onSelect,
}: {
  desktop: boolean;
  unit: "月" | "日";
  position: number;
  clamp: (position: number) => number;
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
    if (dial.current?.querySelector(".blog-dial-value:focus"))
      selectedButton.current?.focus({ preventScroll: true });
  }, [position]);
  const drag = useRef({ start: 0, origin: 0, moved: false });
  function moveTo(target: number) {
    const value = clamp(target);
    if (value !== position) onSelect(valueAt(value));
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
      if (clamp(position + Math.sign(e.deltaY)) === position) return;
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
      style={{ "--rotation": `${-position * step}deg` } as CSSProperties}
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
        const target = clamp(
          state.origin +
            distance /
              (Math.max(el.clientWidth, el.clientHeight) *
                (byDay ? 0.08 : 0.14)),
        );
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
      <WatchMovement desktop={desktop} radius={radius} slots={slots} />
      {Array.from({ length: visible * 2 + 3 }, (_, i) => {
        const delta = i - visible - 1;
        const target = position + delta;
        if (clamp(target) !== target) return null;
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
        const active = byDay ? value === selected : delta === 0;
        return (
          <button
            key={target}
            type="button"
            className="blog-dial-value"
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
  );
}

function DateDial({
  dates,
  range,
  selected,
  onSelect,
}: {
  dates: string[];
  range: ReturnType<typeof blogMonths>;
  selected: string;
  onSelect: (date: string) => void;
}) {
  const desktop = useMediaQuery("(width > 1050px)", { noSsr: true });
  const year = selected.slice(0, 4);
  const month = selected.slice(0, 7);
  const days = blogDays(month);
  const day =
    selected.slice(8) ||
    dates.find((d) => d.startsWith(month))?.slice(8) ||
    "01";
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))];
  const previousYear = years.find((y) => y < year);
  const nextYear = [...years].reverse().find((y) => y > year);
  const counts = new Map<string, number>();
  for (const date of dates) {
    for (const key of [date.slice(0, 7), date])
      counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  function changeYear(next: string | undefined) {
    if (!next) return;
    const first = dates.find((d) => d.startsWith(next));
    if (first) onSelect(first.slice(0, 7));
  }
  const shared = { desktop, counts, selected, onSelect };
  return (
    <div className="blog-dial">
      <div className="watch-case">
        <DialRing
          {...shared}
          unit="日"
          position={Number(day)}
          clamp={days.clamp}
          valueAt={days.date}
        />
        <DialRing
          {...shared}
          unit="月"
          position={range.index(month)}
          clamp={range.clamp}
          valueAt={range.month}
        />
        <div className="blog-year">
          {years.length > 1 && (
            <button
              type="button"
              disabled={!previousYear}
              aria-label="上一个有文章的年份"
              onClick={() => changeYear(previousYear)}
            >
              <ChevronLeft size={16} />
            </button>
          )}
          <span>{year}</span>
          {years.length > 1 && (
            <button
              type="button"
              disabled={!nextYear}
              aria-label="下一个有文章的年份"
              onClick={() => changeYear(nextYear)}
            >
              <ChevronRight size={16} />
            </button>
          )}
          <small>共 {dates.filter((d) => d.startsWith(year)).length} 篇</small>
        </div>
      </div>
    </div>
  );
}

export default function BlogTimeline({
  posts,
  archiveDate,
  onArchiveDate,
  searching,
  onOpen,
}: {
  posts: BlogSummary[];
  archiveDate: string | null;
  onArchiveDate: (archiveDate: string) => void;
  searching: boolean;
  onOpen: (id: number) => void;
}) {
  const dates = posts.map((item) => beijingDate(new Date(item.updatedAt)));
  const latest = dates[0].slice(0, 7);
  const range = blogMonths(dates[0], dates[dates.length - 1]);
  const selected =
    archiveDate && range.contains(range.index(archiveDate.slice(0, 7)))
      ? archiveDate
      : latest;
  let count = 0;
  const days = new Map<string, BlogSummary[]>();
  posts.forEach((item, i) => {
    const date = dates[i];
    if (!searching && !date.startsWith(selected)) return;
    count++;
    if (!days.has(date)) days.set(date, []);
    days.get(date)!.push(item);
  });
  return (
    <div className="blog-archive">
      {!searching && (
        <DateDial
          range={range}
          dates={dates}
          selected={selected}
          onSelect={onArchiveDate}
        />
      )}
      <div className="blog-timeline">
        <h2 aria-live="polite">
          {searching
            ? "搜索结果"
            : selected.slice(0, 4) +
              " 年 " +
              Number(selected.slice(5, 7)) +
              " 月" +
              (selected.length > 7
                ? " " + Number(selected.slice(8)) + " 日"
                : "")}
          <small>{count} 篇</small>
          {!searching && selected.length > 7 && (
            <button
              className="text-xs cursor-pointer text-muted-foreground"
              onClick={() => onArchiveDate(selected.slice(0, 7))}
            >
              查看整月
            </button>
          )}
        </h2>
        {!days.size && (
          <p className="py-10 text-sm text-muted-foreground">
            {selected.length > 7 ? "这一天还没有文章" : "这个月还没有文章"}
            <button
              type="button"
              className="mt-3 flex cursor-pointer items-center gap-1.5 font-medium text-foreground hover:underline underline-offset-4"
              onClick={() => onArchiveDate(latest)}
            >
              回到最近更新 <ArrowRight size={14} aria-hidden="true" />
            </button>
          </p>
        )}
        {[...days].map(([date, items]) => (
          <div className="blog-day" key={date}>
            <time dateTime={date}>
              {searching ? <small>{date.slice(0, 7)}</small> : null}
              <strong>{date.slice(8)}</strong>
              {weekday.format(new Date(date))}
            </time>
            <ul>
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-label={item.title}
                    onClick={() => onOpen(item.id)}
                  >
                    <span className="blog-post-title">{item.title}</span>
                    <span className="blog-excerpt">
                      {taskMarkdownText(
                        item.excerpt.trim().split(/\n\s*\n/)[0],
                      )}
                    </span>
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
