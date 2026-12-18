import WatchMovement from "./WatchMovement";
import { useEffect, useRef, useState, type CSSProperties } from "react";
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

const months = Array.from({ length: 12 }, (_, i) => i + 1);

function MonthDial({
  dates,
  selected,
  onSelect,
}: {
  dates: string[];
  selected: string;
  onSelect: (month: string) => void;
}) {
  const dial = useRef<HTMLDivElement>(null);
  const year = selected.slice(0, 4);
  const month = Number(selected.slice(5));
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))];
  const current = years.indexOf(year);
  const counts = new Map<string, number>();
  for (const date of dates) {
    const key = date.slice(0, 7);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // 保留跨年时的整圈转数，避免 12 月到 1 月反向转过 11 格。
  const [laps, setLaps] = useState(0);
  const turns = 1 - month - laps * 12;
  const drag = useRef({ start: 0, steps: 0, moved: false });
  function changeYear(next: string) {
    const first = dates.find((d) => d.startsWith(next));
    if (!first) return;
    onSelect(first.slice(0, 7));
  }
  function target(delta: number) {
    const index = month - 1 + delta;
    const lap = Math.floor(index / 12);
    const nextYear = years[current - lap] ?? year;
    return nextYear + "-" + String(index - lap * 12 + 1).padStart(2, "0");
  }
  function step(delta: number) {
    setLaps((l) => l + Math.floor((month - 1 + delta) / 12));
    onSelect(target(delta));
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
      e.preventDefault();
      if (e.timeStamp - last > 180) distance = 0;
      last = e.timeStamp;
      distance += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
      if (Math.abs(distance) >= 80) {
        step(Math.sign(distance));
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
      style={{ "--rotation": `${turns * 30}deg` } as CSSProperties}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        drag.current = { start: axis(e), steps: 0, moved: false };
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
        const position =
          distance / (Math.max(el.clientWidth, el.clientHeight) * 0.18);
        const steps = Math.round(position);
        if (steps !== state.steps) step(steps - state.steps);
        state.steps = steps;
        el.style.setProperty("--offset", `${(steps - position) * 30}deg`);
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
          step(delta);
          e.currentTarget
            .querySelectorAll<HTMLButtonElement>(".blog-month")
            [(month + delta + 11) % 12].focus({ preventScroll: true });
        }
      }}
    >
      <div className="watch-case">
        <WatchMovement />
        <div className="blog-year">
          {years.length > 1 && (
            <button
              type="button"
              disabled={current === years.length - 1}
              aria-label="上一个有文章的年份"
              onClick={() => changeYear(years[current + 1])}
            >
              <ChevronLeft size={16} />
            </button>
          )}
          <span>{year}</span>
          {years.length > 1 && (
            <button
              type="button"
              disabled={current === 0}
              aria-label="下一个有文章的年份"
              onClick={() => changeYear(years[current - 1])}
            >
              <ChevronRight size={16} />
            </button>
          )}
          <small>共 {dates.filter((d) => d.startsWith(year)).length} 篇</small>
        </div>
        {months.map((n) => {
          const delta = ((n - month + 18) % 12) - 6;
          const value = target(delta);
          const count = counts.get(value) ?? 0;
          const label = `${value.slice(0, 4)}年${n}月，${count} 篇`;
          return (
            <button
              key={n}
              type="button"
              className="blog-month"
              style={{ "--angle": `${(n - 1) * 30}deg` } as CSSProperties}
              aria-hidden={Math.abs(delta) > 2}
              aria-label={label}
              title={label}
              tabIndex={month === n ? 0 : -1}
              aria-pressed={month === n}
              data-filled={count > 0}
              onClick={() => step(delta)}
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
  const selected =
    month && dates.some((date) => date.startsWith(month.slice(0, 4)))
      ? month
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
        <MonthDial dates={dates} selected={selected} onSelect={onMonth} />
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
