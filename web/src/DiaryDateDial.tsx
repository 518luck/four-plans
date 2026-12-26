import { createPortal } from "react-dom";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "./components/ui/tooltip";
import { createDiaryTurn, diaryDays, diaryMonths } from "./diaryMonths";
import DiarySky from "./DiarySky";
import { diaryDaylight } from "./diary-sky/calendar";
import type { Theme } from "./useThemePreferences";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ApiError, request } from "./api";
import type { DiaryDateCount } from "../../shared/contracts";
import "./diary-dial.css";

const glideMs = 170;

// 数字和轨道共用圆心，inset 是数字到轨道的距离。窄屏把整个表盘转向上方。
const vertical = {
  width: 144,
  height: 544,
  center: -682,
  inset: 24,
  日: { radius: 813, slots: 100 },
  月: { radius: 766, slots: 64 },
};
const horizontal = {
  width: 344,
  height: 560,
  center: -158,
  inset: 42,
  日: { radius: 480, slots: 44 },
  月: { radius: 383, slots: 24 },
};

export type DialLayout = typeof vertical;

function useDaylight(active: boolean) {
  const [period, setPeriod] = useState(() => diaryDaylight(Date.now()));
  useLayoutEffect(() => {
    if (!active) return;
    const tick = () => setPeriod(diaryDaylight(Date.now()));
    let timer: number;
    function sync() {
      clearInterval(timer);
      if (document.hidden) return;
      tick();
      timer = window.setInterval(tick, 30_000);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [active]);
  return period;
}

const DialRing = memo(function DialRing({
  desktop,
  turn,
  unit,
  position,
  offset,
  setOffset,
  valueAt,
  counts,
  selected,
  onSelect,
}: {
  desktop: boolean;
  turn: ReturnType<typeof createDiaryTurn>;
  unit: "月" | "日";
  position: number;
  offset: number;
  setOffset: (offset: number) => void;
  valueAt: (position: number) => string;
  counts: Map<string, number>;
  selected: string;
  onSelect: (date: string) => void;
}) {
  const dial = useRef<HTMLDivElement>(null);
  const byDay = unit === "日";
  const layout = desktop ? vertical : horizontal;
  const { width, height, center, inset } = layout;
  const { slots, radius } = layout[unit];
  const visible = byDay ? 4 : 2;
  const step = 360 / slots;
  const radians = (2 * Math.PI) / slots;
  const dotPitch = (radius * radians) / 3;
  const selectedButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (dial.current?.querySelector(".diary-dial-value:focus"))
      selectedButton.current?.focus({ preventScroll: true });
  }, [position]);
  const motion = useRef({
    value: position,
    target: position,
    selected: position,
    drive: 0,
    frame: 0,
    last: 0,
    snap: 0,
    gliding: false,
  });
  const drag = useRef({
    start: 0,
    origin: 0,
    moved: false,
    braking: false,
    samples: [] as { time: number; value: number }[],
  });
  const select = useRef(onSelect);
  const stop = useCallback(() => {
    const m = motion.current;
    cancelAnimationFrame(m.frame);
    clearTimeout(m.snap);
    m.snap = 0;
    m.frame = 0;
    m.gliding = false;
    m.target = m.value;
  }, []);
  const cancel = useCallback(() => {
    stop();
    const m = motion.current;
    m.value = m.target = m.selected;
    setOffset(0);
  }, [stop, setOffset]);
  useLayoutEffect(() => {
    select.current = onSelect;
    const m = motion.current;
    // 另一圈或侧栏改变日期时只校正读数，星轨只跟随主动拨动。
    if (m.selected !== position) {
      m.selected = position;
      cancel();
    }
  }, [position, onSelect, cancel]);

  function renderTurn(next: number, dragging = false) {
    const m = motion.current;
    const nearest = Math.round(next);
    m.drive += (m.value - next) * (byDay ? 14 : 24);
    m.value = next;
    // 只让转动的星轨和行星重算样式，避免整个表盘继承每帧的角度。
    const orbits = dial.current!.parentElement!.querySelectorAll<SVGElement>(
      ".diary-orbit, .diary-planet",
    );
    for (const orbit of orbits)
      orbit.style.setProperty(
        byDay ? "--day-drive" : "--month-drive",
        `${m.drive}deg`,
      );
    // 数字与刻度一起更新。快速跨过多格时，旧数字也只会偏离中心半格以内。
    setOffset(nearest - next);
    if (nearest !== m.selected) {
      m.selected = nearest;
      turn.preview(valueAt(nearest));
    }
    if (!dragging && !m.snap && nearest === Math.round(m.target))
      turn.commit(select.current);
  }
  function animate(target: number, glide = false) {
    turn.begin(cancel);
    const m = motion.current;
    m.target = target;
    m.gliding = glide;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (!m.snap) m.target = Math.round(target);
      renderTurn(m.target);
      return;
    }
    if (m.frame) return;
    m.last = performance.now();
    function tick(now: number) {
      const dt = Math.max(0, now - m.last);
      m.last = now;
      // 对齐时仍保留小数，下一次滚动能接着累加，直到表盘完全停稳。
      const goal = m.snap ? m.target : Math.round(m.target);
      const remaining = goal - m.value;
      // 按帧间隔衰减剩余距离，连续输入只改目标，不重启动画。
      const next =
        Math.abs(remaining) < 0.002
          ? goal
          : m.value +
            remaining * (1 - Math.exp(-dt / (m.gliding ? glideMs : 58)));
      m.frame = next === goal ? 0 : requestAnimationFrame(tick);
      if (!m.frame) {
        m.target = goal;
        m.gliding = false;
      }
      renderTurn(next);
    }
    m.frame = requestAnimationFrame(tick);
  }
  function axis(e: React.PointerEvent<HTMLDivElement>) {
    return desktop ? e.clientY : e.clientX;
  }
  useLayoutEffect(() => {
    const el = dial.current!;
    const m = motion.current;
    m.target = m.value = m.selected;
    setOffset(0);
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      if (m.gliding) stop();
      const pixels =
        e.deltaY *
        (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? el.clientHeight : 1);
      clearTimeout(m.snap);
      m.snap = window.setTimeout(() => {
        m.snap = 0;
        animate(m.target);
      }, 95);
      animate(m.target + pixels / 100);
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      stop();
      el.removeEventListener("wheel", wheel);
    };
  }, [desktop]);

  return (
    <div
      className="dial-ring"
      data-ring={unit}
      ref={dial}
      style={
        {
          "--turn": `${offset * step}deg`,
          "--center": `${(center / width) * 100}%`,
          "--radius": `${(radius / width) * 100}cqw`,
          "--inset": `${(inset / width) * 100}cqw`,
        } as CSSProperties
      }
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        const braking = motion.current.gliding;
        if (braking) stop();
        drag.current = {
          braking,
          samples: [{ time: e.timeStamp, value: motion.current.value }],
          start: axis(e),
          origin: motion.current.value,
          moved: false,
        };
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
        if (!state.moved) {
          turn.begin(cancel);
          stop();
          el.setPointerCapture(e.pointerId);
        }
        state.moved = true;
        el.dataset.dragging = "true";
        const pitch = (radius - inset) * radians * (el.clientWidth / width);
        const target = state.origin + distance / pitch;
        state.samples.push({ time: e.timeStamp, value: target });
        while (
          state.samples.length > 2 &&
          state.samples[1].time < e.timeStamp - 80
        )
          state.samples.shift();
        motion.current.target = target;
        renderTurn(target, true);
      }}
      onPointerUp={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        const { moved, braking, samples } = drag.current;
        if (!moved && !braking) return;
        e.currentTarget.removeAttribute("data-dragging");
        const value = motion.current.value;
        const first = samples[0],
          last = samples[samples.length - 1];
        // 用松手前一小段的平均速度推算滑行距离。停住再松手只对齐刻度。
        const speed =
          (value - first.value) / Math.max(16, e.timeStamp - first.time);
        const glide =
          e.timeStamp - last.time < 65 &&
          Math.abs(speed) > 0.005 &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const limit = byDay ? 6 : 4;
        const extra = glide
          ? Math.max(-limit, Math.min(limit, speed * glideMs))
          : 0;
        animate(Math.round(value + extra), glide);
      }}
      onLostPointerCapture={(e) => {
        if (
          e.target === e.currentTarget &&
          e.currentTarget.hasAttribute("data-dragging")
        ) {
          e.currentTarget.removeAttribute("data-dragging");
          animate(Math.round(motion.current.value));
        }
      }}
      onClickCapture={(e) => {
        if (e.detail && (drag.current.moved || drag.current.braking))
          e.stopPropagation();
      }}
      role="group"
      aria-label={byDay ? "按日期浏览" : "按月份浏览"}
      onKeyDown={(e) => {
        if (
          ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].includes(e.key)
        ) {
          e.preventDefault();
          const delta = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1;
          if (motion.current.gliding) stop();
          animate(Math.round(motion.current.target) + delta);
          selectedButton.current?.focus({ preventScroll: true });
        }
      }}
    >
      <svg
        className="dial-track"
        viewBox={`0 ${-height / 2} ${width} ${height}`}
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
      >
        <g transform={`translate(${center} 0)`}>
          <circle r={radius} opacity=".48" strokeWidth={desktop ? 0.8 : 1.2} />
          <circle
            r={radius}
            strokeWidth={desktop ? 1.65 : 2.6}
            strokeLinecap="round"
            strokeDasharray={`0 ${dotPitch}`}
            style={{ rotate: "var(--turn)" }}
          />
        </g>
      </svg>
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
          const active = value === selected;
          return (
            <button
              key={delta}
              type="button"
              className="diary-dial-value"
              ref={delta === 0 ? selectedButton : null}
              style={{ "--angle": `${delta * step}deg` } as CSSProperties}
              aria-hidden={Math.abs(delta) > visible}
              aria-label={label}
              title={label}
              tabIndex={delta === 0 ? 0 : -1}
              aria-pressed={active}
              data-filled={count > 0}
              onClick={() => {
                if (delta !== 0) return animate(target);
                turn.cancel();
                onSelect(active && byDay ? value.slice(0, 7) : value);
              }}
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
});

export default function DiaryDateDial({
  theme,
  sidebar,
  filter,
  today,
  active,
  onSelect,
  onUnauthorized,
}: {
  theme: Theme;
  sidebar: { container: HTMLElement; monthPicker: ReactNode } | null;
  filter: string | null;
  today: string;
  active: boolean;
  onSelect: (date: string) => void;
  onUnauthorized: () => void;
}) {
  const [entries, setEntries] = useState<DiaryDateCount[] | null>(null);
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
  const { counts, latest, years } = useMemo(() => {
    const counts = new Map<string, number>();
    const latest = new Map<string, string>();
    const years = new Set<string>();
    // 接口按日期倒序返回，首次遇到的日期就是该年、该月最近的一篇。
    for (const { date, count } of entries ?? []) {
      const year = date.slice(0, 4);
      years.add(year);
      counts.set(date, count);
      for (const key of [year, date.slice(0, 7)]) {
        counts.set(key, (counts.get(key) ?? 0) + count);
        if (!latest.has(key)) latest.set(key, date);
      }
    }
    return { counts, latest, years: [...years] };
  }, [entries]);
  const [preview, setPreview] = useState<string | null>(null);
  const [dayOffset, setDayOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const [turn] = useState(() => createDiaryTurn(setPreview));
  const desktop = useMediaQuery("(width > 1050px)", { noSsr: true });
  useLayoutEffect(() => {
    if (turn.pending) turn.cancel();
  }, [filter, active, desktop, turn]);
  const current = filter ?? (entries?.[0]?.date ?? today).slice(0, 7);
  const selection = preview ?? filter;
  const selected = selection ?? current;
  const layout = desktop ? vertical : horizontal;
  const { width, height } = layout;
  const night = theme === "dark";
  const sun = useDaylight(active && !night);
  const period = night ? "night" : sun;
  const year = selected.slice(0, 4);
  const month = selected.slice(0, 7);
  function dayAt(value: string) {
    return value.length > 7 ? value : (latest.get(value) ?? value + "-01");
  }
  const day = dayAt(selected);
  const dayPosition = diaryDays.index(day);
  const monthPosition = diaryMonths.index(month);
  // 从指定日期拨到相邻月份时，过半格后仍从原来的那天过渡，不能换成本月默认日。
  const [monthOrigin, setMonthOrigin] = useState(day);
  if (!monthOffset && monthOrigin !== day) setMonthOrigin(day);
  const offset = night ? dayOffset || monthOffset : 0;
  let neighbor = day;
  if (offset) {
    // 刻度的偏移方向与读数相反。
    const direction = -Math.sign(offset);
    if (dayOffset) neighbor = diaryDays.valueAt(dayPosition + direction);
    else {
      const other = diaryMonths.valueAt(monthPosition + direction);
      neighbor = monthOrigin.startsWith(other) ? monthOrigin : dayAt(other);
    }
  }
  const previousYear = years.find((y) => y < year);
  const nextYear = [...years].reverse().find((y) => y > year);
  const monthCount = failed || !entries ? "—" : (counts.get(month) ?? 0);
  function changeYear(next: string | undefined) {
    const first = next && latest.get(next);
    if (first) jumpTo(first.slice(0, 7));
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
  function jumpTo(value: string) {
    turn.cancel();
    onSelect(value);
  }
  const shared = { turn, desktop, counts, onSelect };
  return (
    <div
      className="diary-dial"
      data-sky={night ? "night" : "day"}
      data-period={period}
      style={
        { "--dial-width": width, "--dial-height": height } as CSSProperties
      }
    >
      <div className="dial-face">
        <DiarySky
          desktop={desktop}
          period={period}
          date={day}
          neighbor={neighbor}
          progress={Math.abs(offset)}
          layout={layout}
        />
        <DialRing
          {...shared}
          unit="日"
          selected={selection ?? ""}
          position={dayPosition}
          offset={dayOffset}
          setOffset={setDayOffset}
          valueAt={diaryDays.valueAt}
        />
        <DialRing
          {...shared}
          unit="月"
          selected={selection ? month : ""}
          position={monthPosition}
          offset={monthOffset}
          setOffset={setMonthOffset}
          valueAt={diaryMonths.valueAt}
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                className="diary-month-count"
                aria-label={`查看 ${year} 年 ${Number(month.slice(5))} 月全部日记，${monthCount} 篇`}
                onClick={() => jumpTo(month)}
              >
                <span>{monthCount}</span>
                <small>篇</small>
              </button>
            }
          />
          <TooltipContent side={desktop ? "right" : "top"}>
            查看整月日记
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                className="diary-today"
                aria-label="回到今天"
                onClick={() => jumpTo(today)}
              >
                今天
              </button>
            }
          />
          <TooltipContent side={desktop ? "right" : "top"}>
            回到今天
          </TooltipContent>
        </Tooltip>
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
