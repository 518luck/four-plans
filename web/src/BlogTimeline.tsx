import { useEffect, useRef } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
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
  const counts = Array<number>(13).fill(0);
  for (const date of dates)
    if (date.startsWith(year)) counts[Number(date.slice(5, 7))]++;
  function changeYear(next: string) {
    const first = dates.find((d) => d.startsWith(next));
    if (first) onSelect(first.slice(0, 7));
  }
  function select(value: number) {
    onSelect(year + "-" + String(value).padStart(2, "0"));
  }
  function step(delta: number) {
    const next = month + delta;
    if (next === 13 && current > 0) onSelect(years[current - 1] + "-01");
    else if (next === 0 && current < years.length - 1)
      onSelect(years[current + 1] + "-12");
    else select(((next + 11) % 12) + 1);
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
      <svg viewBox="0 0 400 400" aria-hidden="true" fill="none">
        <circle cx="200" cy="200" r="198" stroke="var(--border)" />
        <circle cx="200" cy="200" r="106" stroke="var(--border)" />
        {Array.from({ length: 120 }, (_, i) => (
          <path
            key={i}
            d={
              i % 10 === 0
                ? "M200 10v18"
                : i % 5 === 0
                  ? "M200 10v10"
                  : "M200 10v5"
            }
            transform={`rotate(${i * 3} 200 200)`}
            stroke={i % 10 === 0 ? "currentColor" : "var(--muted)"}
            opacity={i % 10 === 0 ? 0.7 : 0.4}
          />
        ))}
        <path
          d="M200 34V5"
          transform={`rotate(${month * 30} 200 200)`}
          stroke="var(--dial-ink)"
          strokeWidth="3"
        />
      </svg>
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
        <small>共 {counts.reduce((a, b) => a + b)} 篇</small>
      </div>
      {months.map((n) => {
        const angle = (n * Math.PI) / 6;
        const label = `${year}年${n}月，${counts[n]} 篇`;
        return (
          <button
            key={n}
            type="button"
            className="blog-month"
            style={{
              left: 50 + 35 * Math.sin(angle) + "%",
              top: 50 - 35 * Math.cos(angle) + "%",
            }}
            aria-label={label}
            title={label}
            tabIndex={month === n ? 0 : -1}
            aria-pressed={month === n}
            data-filled={counts[n] > 0}
            onClick={() => select(n)}
          >
            {n}
          </button>
        );
      })}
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
            这个月还没有文章。
            <button
              className="cursor-pointer text-foreground underline underline-offset-4"
              onClick={() => onMonth(latest)}
            >
              回到最近更新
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
