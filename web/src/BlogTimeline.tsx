import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { blogMonths } from "./blogMonths";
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

function MonthDial({
  dates,
  range,
  selected,
  onSelect,
}: {
  dates: string[];
  range: ReturnType<typeof blogMonths>;
  selected: string;
  onSelect: (month: string) => void;
}) {
  const dial = useRef<HTMLDivElement>(null);
  const year = selected.slice(0, 4);
  const desktop = useMediaQuery("(width > 1050px)", { noSsr: true });
  // 桌面只露出大表盘的右缘，每月转 10°，跨年时沿同一方向连续移动。
  const slots = desktop ? 36 : 12;
  const step = 360 / slots;
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))];
  const previousYear = years.find((y) => y < year);
  const nextYear = [...years].reverse().find((y) => y > year);
  const position = range.index(selected);
  const selectedButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (dial.current?.querySelector(".blog-month:focus"))
      selectedButton.current?.focus({ preventScroll: true });
  }, [selected]);
  const counts = new Map<string, number>();
  for (const date of dates) {
    const key = date.slice(0, 7);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const drag = useRef({ start: 0, origin: 0, moved: false });
  function changeYear(next: string | undefined) {
    if (!next) return;
    const first = dates.find((d) => d.startsWith(next));
    if (first) onSelect(first.slice(0, 7));
  }
  function moveTo(target: number) {
    const value = range.clamp(target);
    if (value !== position) onSelect(range.month(value));
  }
  function axis(e: React.PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    return el.offsetWidth > el.offsetHeight ? e.clientX : e.clientY;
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
      if (range.clamp(position + Math.sign(e.deltaY)) === position) return;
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
  }, [selected, dates]);

  return (
    <div
      className="blog-dial"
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
        state.moved = true;
        el.dataset.dragging = "true";
        const target = range.clamp(
          state.origin +
            distance / (Math.max(el.clientWidth, el.clientHeight) * 0.18),
        );
        const snapped = Math.round(target);
        moveTo(snapped);
        el.style.setProperty("--offset", `${(snapped - target) * step}deg`);
      }}
      onLostPointerCapture={endDrag}
      onClickCapture={(e) => {
        if (e.detail && drag.current.moved) e.stopPropagation();
      }}
      role="group"
      aria-label="按月份浏览"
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
      <div className="watch-case">
        <WatchMovement slots={slots} />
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
        {Array.from({ length: slots }, (_, slot) => {
          const delta =
            ((slot - (position % slots) + slots * 1.5) % slots) - slots / 2;
          const target = position + delta;
          const value = range.month(target);
          const n = Number(value.slice(5));
          const count = counts.get(value) ?? 0;
          const label = `${value.slice(0, 4)}年${n}月，${count} 篇`;
          return (
            <button
              key={slot}
              type="button"
              className="blog-month"
              ref={delta === 0 ? selectedButton : null}
              disabled={!range.contains(target)}
              style={{ "--angle": `${slot * step}deg` } as CSSProperties}
              aria-hidden={Math.abs(delta) > 2}
              aria-label={label}
              title={label}
              tabIndex={delta === 0 ? 0 : -1}
              aria-pressed={delta === 0}
              data-filled={count > 0}
              onClick={() => moveTo(target)}
            >
              <span>{String(n).padStart(2, "0")}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function BlogTimeline({
  posts,
  month,
  onMonth,
  searching,
  onOpen,
}: {
  posts: BlogSummary[];
  month: string | null;
  onMonth: (month: string) => void;
  searching: boolean;
  onOpen: (id: number) => void;
}) {
  const dates = posts.map((item) => beijingDate(new Date(item.updatedAt)));
  const latest = dates[0].slice(0, 7);
  const range = blogMonths(dates[0], dates[dates.length - 1]);
  const selected = month && range.contains(range.index(month)) ? month : latest;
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
        <MonthDial
          range={range}
          dates={dates}
          selected={selected}
          onSelect={onMonth}
        />
      )}
      <div className="blog-timeline">
        <h2 aria-live="polite">
          {searching
            ? "搜索结果"
            : selected.slice(0, 4) + " 年 " + Number(selected.slice(5)) + " 月"}
          <small>{count} 篇</small>
        </h2>
        {!days.size && (
          <p className="py-10 text-sm text-muted-foreground">
            这个月还没有文章
            <button
              type="button"
              className="mt-3 flex cursor-pointer items-center gap-1.5 font-medium text-foreground hover:underline underline-offset-4"
              onClick={() => onMonth(latest)}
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
