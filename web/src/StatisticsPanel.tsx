import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type CSSProperties,
} from "react";
import {
  Activity,
  CalendarDays,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Circle,
  Star,
  Bell,
  ArrowRight,
  LoaderCircle,
  ListTodo,
  Percent,
  Trophy,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { FilterToggleGroup, RollingNumber } from "./interactions";
import {
  request,
  addDays,
  today,
  type ActivityDay,
  type PlanStatistics,
  type DayDetail,
  type Bucket,
} from "./api";
import "./statistics.css";

const bucketLabels: Record<Bucket, string> = {
  today: "今天计划",
  three: "三天计划",
  week: "周计划",
  month: "月计划",
};

function formatTime(isoString?: string): string {
  if (!isoString) return "";
  try {
    const d = new Date(isoString);
    if (!Number.isFinite(d.getTime())) return "";
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return "";
  }
}

type Mode = "daily" | "weekly" | "cumulative";
const RIPPLE_DURATION = 1000;
const RIPPLE_STEP = 32;
type Week = {
  start: string;
  end: string;
  count: number;
  days: (ActivityDay | null)[];
};
const modes: { value: Mode; label: string }[] = [
  { value: "daily", label: "每天" },
  { value: "weekly", label: "每周" },
  { value: "cumulative", label: "累计总量" },
];
const number = new Intl.NumberFormat("zh-CN");
const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
  day: "numeric",
});
function longDate(date: string) {
  return dateFormatter.format(new Date(`${date}T12:00:00Z`));
}
const fullDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "long",
});
function fullDate(date: string) {
  return fullDateFormatter.format(new Date(`${date}T12:00:00Z`));
}
function level(value: number, maximum: number) {
  return value <= 0
    ? 0
    : Math.max(1, Math.min(4, Math.ceil((value / Math.max(maximum, 1)) * 4)));
}
function makeWeeks(days: ActivityDay[]): Week[] {
  if (!days.length) return [];
  const offset = (new Date(`${days[0].date}T12:00:00Z`).getUTCDay() + 6) % 7;
  const first = addDays(days[0].date, -offset);
  return Array.from(
    { length: Math.ceil((offset + days.length) / 7) },
    (_, column) => {
      const values = Array.from(
        { length: 7 },
        (_, row) => days[column * 7 + row - offset] || null,
      );
      const valid = values.filter((day): day is ActivityDay => !!day);
      return {
        start: valid[0]?.date || addDays(first, column * 7),
        end: valid.at(-1)?.date || addDays(first, column * 7 + 6),
        count: valid.reduce((sum, day) => sum + day.count, 0),
        days: values,
      };
    },
  );
}

function ActivityYearPicker({
  value,
  years,
  pending,
  onChange,
}: {
  value: string;
  years: number[];
  pending: boolean;
  onChange: (value: string) => void;
}) {
  const options = [
    { value: "recent", label: "最近 365 天" },
    ...years.map((year) => ({ value: String(year), label: `${year} 年` })),
  ];
  const label =
    options.find((option) => option.value === value)?.label ?? options[0].label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="activity-year-trigger"
            aria-label={`活动年份：${label}`}
          />
        }
      >
        {pending ? (
          <LoaderCircle className="spin" data-icon="inline-start" />
        ) : (
          <CalendarDays data-icon="inline-start" />
        )}
        {label}
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="活动年份">
        <DropdownMenuGroup>
          <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
            {options.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function StatisticsPanel({
  statistics,
  autoRipple,
  loading,
  onRetry,
  onOpenToday,
}: {
  statistics?: PlanStatistics;
  autoRipple: boolean;
  loading: boolean;
  onRetry: () => void;
  onOpenToday: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const [year, setYear] = useState("recent");
  const [historical, setHistorical] = useState<{
    year: string;
    data: PlanStatistics;
  } | null>(null);
  const [yearError, setYearError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (year === "recent") {
      setYearError("");
      return;
    }
    const controller = new AbortController();
    let active = true;
    setYearError("");
    void request<PlanStatistics>(`/api/statistics?year=${year}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
    })
      .then((data) => {
        if (active) setHistorical({ year, data });
      })
      .catch((error) => {
        if (active) setYearError((error as Error).message);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [year, statistics, retry]);
  const data = year === "recent" ? statistics : historical?.data || statistics;
  const pendingYear =
    year !== "recent" && historical?.year !== year && !yearError;
  const shownYear =
    year === "recent" || !historical ? "recent" : historical.year;
  const yearControl = (
    <ActivityYearPicker
      value={year}
      years={statistics?.years || []}
      pending={pendingYear}
      onChange={(value) => {
        setYear(value);
        setYearError("");
      }}
    />
  );
  return (
    <motion.section
      className="statistics-page"
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, type: "tween" }}
      aria-label="计划统计"
    >
      <div className="statistics-heading">
        <h1>
          计划统计<span className="heading-dot">.</span>
        </h1>
        <p>每一份完成，都在积累进步。</p>
      </div>
      {!data ? (
        <div className="statistics-unavailable" role="status">
          {yearControl}
          {loading || (year !== "recent" && !yearError) ? (
            <>
              <LoaderCircle size={22} className="spin" />
              <p>正在读取统计…</p>
            </>
          ) : (
            <>
              <p>{yearError || "暂时无法读取统计数据。"}</p>
              <Button
                variant="outline"
                onClick={() =>
                  year === "recent" ? onRetry() : setRetry((n) => n + 1)
                }
              >
                重新读取
              </Button>
            </>
          )}
        </div>
      ) : (
        <>
          {yearError && (
            <div className="activity-year-error" role="alert">
              {yearError}
              <Button variant="ghost" onClick={() => setRetry((n) => n + 1)}>
                重试
              </Button>
            </div>
          )}
          <StatisticsContent
            statistics={data}
            autoRipple={autoRipple}
            yearControl={yearControl}
            rangeLabel={
              shownYear === "recent" ? "最近 365 天" : `${shownYear} 年`
            }
            onOpenToday={onOpenToday}
          />
        </>
      )}
    </motion.section>
  );
}

function StatisticsContent({
  statistics,
  autoRipple,
  yearControl,
  rangeLabel,
  onOpenToday,
}: {
  statistics: PlanStatistics;
  autoRipple: boolean;
  yearControl: React.ReactNode;
  rangeLabel: string;
  onOpenToday: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const [mode, setMode] = useState<Mode>("daily");
  const [ripple, setRipple] = useState<{
    column: number;
    row: number;
    serial: number;
  } | null>(null);
  const rippleSerial = useRef(0);
  const lastInteraction = useRef(0);
  const [activeIndex, setActiveIndex] = useState(statistics.days.length - 1);
  const [selectedDate, setSelectedDate] = useState<string>(
    () => statistics.end || today(),
  );
  const [dayDetail, setDayDetail] = useState<DayDetail | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [dayError, setDayError] = useState("");
  const dayCache = useRef<Map<string, DayDetail>>(new Map());
  const cachedStatistics = useRef(statistics);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (
      statistics.end &&
      (selectedDate > statistics.end || selectedDate < statistics.start)
    ) {
      setSelectedDate(statistics.end);
    }
  }, [statistics.start, statistics.end]);

  useEffect(() => {
    if (!selectedDate) return;
    // Each authoritative board refresh can include task edits that do not alter
    // completion counts, so invalidate details even when the totals match.
    if (cachedStatistics.current !== statistics) {
      dayCache.current.clear();
      cachedStatistics.current = statistics;
    }
    if (dayCache.current.has(selectedDate)) {
      setDayDetail(dayCache.current.get(selectedDate)!);
      setDayLoading(false);
      setDayError("");
      return;
    }
    const controller = new AbortController();
    let active = true;
    setDayLoading(true);
    setDayError("");
    void request<DayDetail>(`/api/statistics/day?date=${selectedDate}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
    })
      .then((data) => {
        if (active) {
          dayCache.current.set(selectedDate, data);
          setDayDetail(data);
          setDayLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setDayError((err as Error).message);
          setDayLoading(false);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedDate, reloadToken, statistics]);

  useEffect(() => {
    if (mode === "daily") {
      const idx = statistics.days.findIndex((d) => d.date === selectedDate);
      if (idx >= 0) {
        setActiveIndex(idx);
      }
    }
  }, [selectedDate, mode, statistics.days]);

  const handlePrevDay = () => {
    setSelectedDate((prev) => {
      const nextDate = addDays(prev, -1);
      if (statistics.start && nextDate < statistics.start) return prev;
      return nextDate;
    });
  };

  const handleNextDay = () => {
    setSelectedDate((prev) => {
      const nextDate = addDays(prev, 1);
      if (statistics.end && nextDate > statistics.end) return prev;
      return nextDate;
    });
  };

  const handleToday = () => {
    const currentToday = today();
    if (
      (!statistics.start || currentToday >= statistics.start) &&
      (!statistics.end || currentToday <= statistics.end)
    ) {
      setSelectedDate(currentToday);
    } else if (statistics.end) {
      setSelectedDate(statistics.end);
    }
  };

  const handleRetry = () => {
    dayCache.current.delete(selectedDate);
    setReloadToken((t) => t + 1);
  };

  const [tooltip, setTooltip] = useState<{
    kind: "day" | "week";
    index: number;
    x: number;
    y: number;
  } | null>(null);
  const card = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const tooltipId = useId();
  const weeks = useMemo(() => makeWeeks(statistics.days), [statistics.days]);
  const maxDaily = Math.max(
    1,
    ...statistics.days.map((day) =>
      mode === "cumulative" ? day.cumulative : day.count,
    ),
  );
  const maxWeekly = Math.max(1, ...weeks.map((week) => week.count));
  const inRangeCount = statistics.days.reduce((sum, day) => sum + day.count, 0);
  const activeDays = statistics.days.filter((day) => day.count > 0).length;
  const months = weeks.flatMap((week, index) => {
    const day =
      week.days.find((day) => day?.date.endsWith("-01")) ||
      week.days.find((day) => day?.date === statistics.start);
    return day ? [{ index, label: `${Number(day.date.slice(5, 7))}月` }] : [];
  });
  useEffect(() => {
    setActiveIndex(
      mode === "weekly" ? weeks.length - 1 : statistics.days.length - 1,
    );
    setTooltip(null);
    const element = scroller.current;
    if (element)
      element.scrollLeft = Math.max(
        0,
        element.scrollWidth - element.clientWidth,
      );
  }, [statistics.end, mode, weeks.length, statistics.days.length]);
  useEffect(() => {
    setRipple(null);
    if (!autoRipple || reduceMotion || !weeks.length) return;
    const play = () => {
      const element = scroller.current;
      if (
        !element ||
        document.hidden ||
        Date.now() - lastInteraction.current < 10000
      )
        return;
      const bounds = element.getBoundingClientRect();
      if (bounds.bottom <= 0 || bounds.top >= window.innerHeight) return;
      const column = Math.max(
        0,
        Math.min(
          weeks.length - 1,
          Math.floor(
            (element.scrollLeft + element.clientWidth / 2) /
              (element.scrollWidth / weeks.length),
          ),
        ),
      );
      setRipple({ column, row: 3, serial: ++rippleSerial.current });
    };
    let timer: number | undefined;
    const visibility = () => {
      window.clearInterval(timer);
      if (document.hidden) {
        setRipple(null);
        return;
      }
      timer = window.setInterval(play, 10000);
    };
    play();
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [autoRipple, reduceMotion, weeks.length, statistics.end, mode]);
  useEffect(() => {
    if (!ripple) return;
    const farthest = Math.hypot(
      Math.max(ripple.column, weeks.length - 1 - ripple.column),
      Math.max(ripple.row, 6 - ripple.row),
    );
    const timeout = window.setTimeout(
      () => setRipple(null),
      RIPPLE_DURATION + farthest * RIPPLE_STEP + 50,
    );
    return () => window.clearTimeout(timeout);
  }, [ripple, weeks.length]);
  useEffect(() => {
    const hide = () => setTooltip(null);
    window.addEventListener("resize", hide);
    return () => window.removeEventListener("resize", hide);
  }, []);
  function showTooltip(
    button: HTMLButtonElement,
    kind: "day" | "week",
    index: number,
  ) {
    const parent = card.current?.getBoundingClientRect();
    if (!parent) return;
    const bounds = button.getBoundingClientRect();
    setTooltip({
      kind,
      index,
      x: Math.max(
        112,
        Math.min(
          parent.width - 112,
          bounds.left + bounds.width / 2 - parent.left,
        ),
      ),
      y: bounds.top - parent.top - 8,
    });
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const total = mode === "weekly" ? weeks.length : statistics.days.length;
    const steps: Record<string, number> = {
      ArrowLeft: mode === "weekly" ? -1 : -7,
      ArrowRight: mode === "weekly" ? 1 : 7,
      ArrowUp: -1,
      ArrowDown: 1,
    };
    const target =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? total - 1
          : event.key in steps
            ? index + steps[event.key]
            : null;
    if (event.key === "Escape") {
      setTooltip(null);
      return;
    }
    if (target === null) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(total - 1, target));
    setActiveIndex(next);
    if (mode === "daily") {
      const day = statistics.days[next];
      if (day) setSelectedDate(day.date);
    }
    cells.current[next]?.focus();
  }
  function activate(
    button: HTMLButtonElement,
    kind: "day" | "week",
    index: number,
    column: number,
    row: number,
    date?: string,
  ) {
    lastInteraction.current = Date.now();
    setActiveIndex(index);
    showTooltip(button, kind, index);
    if (date) {
      setSelectedDate(date);
    }
    if (!reduceMotion)
      setRipple({ column, row, serial: ++rippleSerial.current });
  }
  function rippleRing(column: number, row: number) {
    if (!ripple || reduceMotion) return null;
    return (
      <span
        key={ripple.serial}
        className="activity-cell-ripple"
        aria-hidden="true"
        style={{
          animationDelay: `${Math.hypot(column - ripple.column, row - ripple.row) * RIPPLE_STEP}ms`,
        }}
      />
    );
  }
  const tooltipDay =
    tooltip?.kind === "day" ? statistics.days[tooltip.index] : null;
  const tooltipWeek = tooltip?.kind === "week" ? weeks[tooltip.index] : null;
  const metrics = [
    {
      value: number.format(statistics.totalPlans),
      suffix: "",
      label: "计划总数",
      icon: ListTodo,
      hint: "所有日期的现有计划，不包含回收站。",
    },
    {
      value: number.format(statistics.completedPlans),
      suffix: "",
      label: "已完成计划",
      icon: CircleCheck,
      hint: `当前已完成且未删除的计划。${statistics.estimatedCompletions > 0 ? `其中 ${statistics.estimatedCompletions} 项旧记录的完成日期按最后修改时间估算。` : ""}`,
    },
    {
      value: statistics.completionRate,
      suffix: "%",
      label: "完成率",
      icon: Percent,
      hint: "已完成计划占现有计划的比例。",
    },
    {
      value: statistics.longestStreak,
      suffix: " 天",
      label: "最长连续完成",
      icon: Trophy,
      hint: "按实际完成日期计算，连续每天至少完成一项计划。",
    },
    {
      value: statistics.currentStreak,
      suffix: " 天",
      label: "当前连续完成",
      icon: Activity,
      hint: "今天尚未完成时沿用截至昨天的连续记录；中断一天后归零。",
    },
  ];
  return (
    <>
      <dl className="statistics-metrics" aria-label="计划统计指标">
        {metrics.map(({ icon: Icon, ...metric }) => (
          <div key={metric.label} title={metric.hint}>
            <dt>
              {metric.label}
              <Icon size={15} aria-hidden="true" />
            </dt>
            <dd>
              <RollingNumber value={metric.value} suffix={metric.suffix} />
            </dd>
          </div>
        ))}
      </dl>
      <section className="activity-card" ref={card} aria-label="完成活动">
        <header className="activity-heading">
          <div>
            <h2>完成活动</h2>
            <p>
              {rangeLabel} · {number.format(inRangeCount)} 项完成，
              {number.format(activeDays)} 个活跃日
            </p>
          </div>
          <div className="activity-controls">
            {yearControl}
            <FilterToggleGroup
              items={modes}
              value={mode}
              ariaLabel="活动统计方式"
              onChange={(nextMode) => {
                setMode(nextMode);
                setTooltip(null);
              }}
            />
          </div>
        </header>
        <div
          className="activity-scroller"
          ref={scroller}
          onScroll={() => {
            const element = document.activeElement;
            if (
              element instanceof HTMLButtonElement &&
              element.dataset.activityKind &&
              scroller.current?.contains(element)
            )
              showTooltip(
                element,
                element.dataset.activityKind as "day" | "week",
                Number(element.dataset.activityIndex),
              );
            else setTooltip(null);
          }}
        >
          <div
            className="activity-calendar"
            style={
              {
                "--activity-weeks": weeks.length,
                "--activity-ripple-duration": `${RIPPLE_DURATION}ms`,
              } as CSSProperties
            }
          >
            <div
              className="heatmap-columns"
              role="group"
              aria-label={
                mode === "weekly"
                  ? "按周完成活动，可用方向键查看"
                  : "按天完成热力图，左右方向键切换周，上下方向键切换天"
              }
            >
              {weeks.map((week, column) => (
                <div className="heatmap-week" key={week.start}>
                  {mode === "weekly" ? (
                    <Button
                      variant="ghost"
                      className="heatmap-week-bar"
                      ref={(element) => {
                        cells.current[column] = element;
                      }}
                      tabIndex={activeIndex === column ? 0 : -1}
                      data-activity-kind="week"
                      data-activity-index={column}
                      aria-label={`${longDate(week.start)}至${longDate(week.end)}，完成${week.count}项计划`}
                      aria-describedby={
                        tooltip?.kind === "week" && tooltip.index === column
                          ? tooltipId
                          : undefined
                      }
                      onPointerEnter={(event) =>
                        showTooltip(event.currentTarget, "week", column)
                      }
                      onPointerLeave={(event) => {
                        if (document.activeElement !== event.currentTarget)
                          setTooltip(null);
                      }}
                      onFocus={(event) => {
                        setActiveIndex(column);
                        showTooltip(event.currentTarget, "week", column);
                      }}
                      onBlur={() => setTooltip(null)}
                      onKeyDown={(event) => keyboard(event, column)}
                      onClick={(event) => {
                        const bounds =
                          event.currentTarget.getBoundingClientRect();
                        const row =
                          event.detail === 0
                            ? 3
                            : Math.max(
                                0,
                                Math.min(
                                  6,
                                  Math.floor(
                                    (event.clientY - bounds.top) /
                                      (bounds.height / 7),
                                  ),
                                ),
                              );
                        activate(
                          event.currentTarget,
                          "week",
                          column,
                          column,
                          row,
                        );
                      }}
                    >
                      {Array.from({ length: 7 }, (_, row) => (
                        <span
                          key={row}
                          className="heatmap-cell"
                          data-level={
                            row >= 7 - Math.ceil((week.count / maxWeekly) * 7)
                              ? level(week.count, maxWeekly)
                              : 0
                          }
                        >
                          {rippleRing(column, row)}
                        </span>
                      ))}
                    </Button>
                  ) : (
                    week.days.map((day, row) => {
                      if (!day)
                        return (
                          <span
                            key={row}
                            className="heatmap-cell outside-range"
                            aria-hidden="true"
                          />
                        );
                      const index =
                        column * 7 +
                        row -
                        ((new Date(
                          `${statistics.start}T12:00:00Z`,
                        ).getUTCDay() +
                          6) %
                          7);
                      const value =
                        mode === "cumulative" ? day.cumulative : day.count;
                      return (
                        <Button
                          variant="ghost"
                          key={day.date}
                          className="heatmap-cell"
                          data-level={level(value, maxDaily)}
                          ref={(element) => {
                            cells.current[index] = element;
                          }}
                          tabIndex={activeIndex === index ? 0 : -1}
                          data-activity-kind="day"
                          data-activity-index={index}
                          aria-label={`${longDate(day.date)}，${mode === "cumulative" ? "截至当天累计完成" : "完成"}${value}项计划`}
                          aria-describedby={
                            tooltip?.kind === "day" && tooltip.index === index
                              ? tooltipId
                              : undefined
                          }
                          onPointerEnter={(event) =>
                            showTooltip(event.currentTarget, "day", index)
                          }
                          onPointerLeave={(event) => {
                            if (document.activeElement !== event.currentTarget)
                              setTooltip(null);
                          }}
                          onFocus={(event) => {
                            setActiveIndex(index);
                            showTooltip(event.currentTarget, "day", index);
                          }}
                          onBlur={() => setTooltip(null)}
                          data-selected={
                            day.date === selectedDate ? "true" : undefined
                          }
                          onKeyDown={(event) => keyboard(event, index)}
                          onClick={(event) =>
                            activate(
                              event.currentTarget,
                              "day",
                              index,
                              column,
                              row,
                              day.date,
                            )
                          }
                        >
                          {rippleRing(column, row)}
                        </Button>
                      );
                    })
                  )}
                </div>
              ))}
            </div>
            <div className="heatmap-months" aria-hidden="true">
              {months.map((month) => (
                <span
                  key={month.index}
                  style={{
                    gridColumn: `${month.index + 1} / span ${Math.min(2, weeks.length - month.index)}`,
                  }}
                >
                  {month.label}
                </span>
              ))}
            </div>
          </div>
        </div>
        {tooltip && (tooltipDay || tooltipWeek) && (
          <div
            className="activity-tooltip"
            role="tooltip"
            id={tooltipId}
            style={{ left: tooltip.x, top: tooltip.y }}
          >
            <strong>
              {tooltipDay
                ? longDate(tooltipDay.date)
                : `${longDate(tooltipWeek!.start)} — ${longDate(tooltipWeek!.end)}`}
            </strong>
            <span>
              {mode === "cumulative" ? "截至当天累计完成" : "完成"}{" "}
              {number.format(
                tooltipDay
                  ? mode === "cumulative"
                    ? tooltipDay.cumulative
                    : tooltipDay.count
                  : tooltipWeek!.count,
              )}{" "}
              项计划
            </span>
          </div>
        )}
        <footer className="activity-footer">
          <span>
            {statistics.start} — {statistics.end}
          </span>
        </footer>
      </section>
      <DayRecordCard
        date={selectedDate}
        detail={dayDetail}
        loading={dayLoading}
        error={dayError}
        minDate={statistics.start}
        maxDate={statistics.end}
        onPrevDay={handlePrevDay}
        onNextDay={handleNextDay}
        onToday={handleToday}
        onOpenToday={onOpenToday}
        onRetry={handleRetry}
      />
    </>
  );
}

function DayRecordCard({
  date,
  detail,
  loading,
  error,
  minDate,
  maxDate,
  onPrevDay,
  onNextDay,
  onToday,
  onOpenToday,
  onRetry,
}: {
  date: string;
  detail: DayDetail | null;
  loading: boolean;
  error: string;
  minDate?: string;
  maxDate?: string;
  onPrevDay: () => void;
  onNextDay: () => void;
  onToday: () => void;
  onOpenToday: () => void;
  onRetry: () => void;
}) {
  const todayDate = today();
  const isViewingToday = date === todayDate;
  const canJumpToToday =
    !isViewingToday &&
    (!maxDate || todayDate <= maxDate) &&
    (!minDate || todayDate >= minDate);
  const canJumpToLatest =
    !isViewingToday && !canJumpToToday && maxDate && date !== maxDate;

  return (
    <section className="activity-day-card" aria-label="该日计划明细">
      <header className="activity-day-header">
        <div className="activity-day-title-wrap">
          <div className="activity-day-title">
            <CalendarCheck
              size={18}
              className="activity-day-title-icon"
              aria-hidden="true"
            />
            <h3>{fullDate(date)}</h3>
            {isViewingToday && (
              <span className="activity-day-badge-today">今天</span>
            )}
          </div>
          {detail && detail.total > 0 && !loading && !error && (
            <p className="activity-day-meta">
              共 {detail.total} 项 · 完成率 {detail.rate}%
            </p>
          )}
        </div>
        <div className="activity-day-actions">
          <div className="activity-day-nav-group">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="前一天"
              title="前一天"
              disabled={Boolean(minDate && date <= minDate)}
              onClick={onPrevDay}
            >
              <ChevronLeft size={14} />
            </Button>
            {canJumpToToday && (
              <Button
                variant="ghost"
                className="activity-day-today-btn"
                onClick={onToday}
                title="跳转到今天"
              >
                回到今天
              </Button>
            )}
            {canJumpToLatest && (
              <Button
                variant="ghost"
                className="activity-day-today-btn"
                onClick={onToday}
                title="跳转到该时段最新一天"
              >
                回到最新
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="后一天"
              title="后一天"
              disabled={Boolean(maxDate && date >= maxDate)}
              onClick={onNextDay}
            >
              <ChevronRight size={14} />
            </Button>
          </div>
          {isViewingToday && (
            <Button
              variant="ghost"
              className="activity-day-go-btn"
              onClick={onOpenToday}
            >
              查看今天的计划
              <ArrowRight size={13} />
            </Button>
          )}
        </div>
      </header>

      {loading ? (
        <div className="activity-day-loading" role="status">
          <LoaderCircle size={16} className="spin" aria-hidden="true" />
          <span>正在加载该日计划明细...</span>
        </div>
      ) : error ? (
        <div className="activity-day-error" role="alert">
          <span>加载失败：{error}</span>
          <Button variant="ghost" onClick={onRetry}>
            重试
          </Button>
        </div>
      ) : !detail || detail.total === 0 ? (
        <div className="activity-day-empty">
          <CalendarDays
            size={32}
            className="activity-day-empty-icon"
            aria-hidden="true"
          />
          <p>这一天没有任何计划记录</p>
          <small>可点击上方热力图的其它日期或使用前后箭头切换查看</small>
        </div>
      ) : (
        <div className="activity-day-grid">
          <DayTaskColumn tasks={detail.completed} completed />
          <DayTaskColumn tasks={detail.uncompleted} completed={false} />
        </div>
      )}
    </section>
  );
}

function DayTaskColumn({
  tasks,
  completed,
}: {
  tasks: DayDetail["completed"];
  completed: boolean;
}) {
  const label = completed ? "已完成" : "未完成";
  const status = completed ? "done" : "pending";
  const Icon = completed ? CircleCheck : Circle;
  return (
    <div className="activity-day-col">
      <div className="activity-day-col-header">
        <span
          className={`activity-col-dot dot-${completed ? "completed" : "uncompleted"}`}
          aria-hidden="true"
        />
        <h4>{label}</h4>
        <span className="activity-col-count">{tasks.length}</span>
      </div>
      <div className="activity-day-task-list">
        {tasks.length === 0 && (
          <div className="activity-day-list-empty">
            {completed ? "暂无已完成计划" : "全部计划均已完成"}
          </div>
        )}
        {tasks.map((task) => {
          const time = completed
            ? formatTime(task.completedAt)
            : task.reminderTime;
          return (
            <div key={task.id} className={`activity-day-task-item ${status}`}>
              <Icon
                size={16}
                className={`task-status-icon ${status}`}
                aria-hidden="true"
              />
              <div className="activity-day-task-content">
                <div className="activity-day-task-header">
                  <span className="activity-day-task-title">
                    {task.priority && (
                      <Star
                        size={12}
                        className="task-priority-star"
                        fill="currentColor"
                        aria-label="高优先级"
                      />
                    )}
                    {task.title}
                  </span>
                  <div className="activity-day-task-badges">
                    <span className={`task-bucket-badge bucket-${task.bucket}`}>
                      {bucketLabels[task.bucket] || task.bucket}
                    </span>
                    {time && (
                      <span
                        className={
                          completed
                            ? "task-time-badge"
                            : "task-time-badge reminder"
                        }
                      >
                        {completed ? (
                          `${time} 完成`
                        ) : (
                          <>
                            <Bell size={10} aria-hidden="true" /> {time}
                          </>
                        )}
                      </span>
                    )}
                  </div>
                </div>
                {task.notes && (
                  <p className="activity-day-task-notes">{task.notes}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
