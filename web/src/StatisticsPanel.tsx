import { useCellTooltip } from "./useCellTooltip";
import PageLoading from "./PageLoading";
import NumberFlow from "@number-flow/react";
import { addDays, beijingDate } from "../../shared/planDates.mts";
import { timeLabel } from "./dateLabels";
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
  useImperativeHandle,
  useLayoutEffect,
  type Ref,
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
  Bell,
  ArrowRight,
  LoaderCircle,
  ListTodo,
  Percent,
  Trophy,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import {
  request,
  type ActivityDay,
  type PlanStatistics,
  type DayDetail,
} from "./api";
import PlanBucketTag from "./PlanBucketTag";
import TaskNotePreview from "./TaskNotePreview";
import "./statistics.css";

const RIPPLE_DURATION = 1000;
const RIPPLE_STEP = 32;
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
function makeWeeks(days: ActivityDay[]) {
  if (!days.length) return [];
  const offset = (new Date(`${days[0].date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from(
    { length: Math.ceil((offset + days.length) / 7) },
    (_, column) => ({
      start: days[Math.max(0, column * 7 - offset)].date,
      days: Array.from(
        { length: 7 },
        (_, row) => days[column * 7 + row - offset] || null,
      ),
    }),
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
  ref,
  statistics,
  autoRipple,
  loading,
  onRetry,
  onOpenToday,
}: {
  ref: Ref<() => void>;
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
  const [refreshVersion, setRefreshVersion] = useState(0);
  // An edit to a completed historical task can leave the entire board unchanged.
  useImperativeHandle(ref, () => () => setRefreshVersion((n) => n + 1), []);
  useEffect(() => {
    if (year === "recent") {
      setYearError("");
      return;
    }
    const controller = new AbortController();
    let active = true;
    setYearError("");
    void request<PlanStatistics>(`/api/statistics?year=${year}`, {
      signal: controller.signal,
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
  }, [year, statistics, refreshVersion]);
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
      {!data ? (
        <div className="statistics-unavailable">
          {yearControl}
          {loading || (year !== "recent" && !yearError) ? (
            <PageLoading>正在读取统计…</PageLoading>
          ) : (
            <>
              <p role="status">{yearError || "暂时无法读取统计数据。"}</p>
              <Button
                variant="outline"
                onClick={() =>
                  year === "recent"
                    ? onRetry()
                    : setRefreshVersion((n) => n + 1)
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
              <Button
                variant="ghost"
                onClick={() => setRefreshVersion((n) => n + 1)}
              >
                重试
              </Button>
            </div>
          )}
          <StatisticsContent
            statistics={data}
            revision={shownYear === "recent" ? refreshVersion : 0}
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
  revision,
  statistics,
  autoRipple,
  yearControl,
  rangeLabel,
  onOpenToday,
}: {
  revision: number;
  statistics: PlanStatistics;
  autoRipple: boolean;
  yearControl: React.ReactNode;
  rangeLabel: string;
  onOpenToday: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const [ripple, setRipple] = useState<{
    column: number;
    row: number;
    serial: number;
  } | null>(null);
  const rippleSerial = useRef(0);
  const lastInteraction = useRef(0);
  const [activeIndex, setActiveIndex] = useState(statistics.days.length - 1);
  const [selectedDate, setSelectedDate] = useState<string>(
    () => statistics.end || beijingDate(),
  );
  const [dayDetail, setDayDetail] = useState<DayDetail | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [dayError, setDayError] = useState("");
  const dayCache = useMemo(
    () => new Map<string, DayDetail>(),
    [statistics, revision],
  );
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
    if (dayCache.has(selectedDate)) {
      setDayDetail(dayCache.get(selectedDate)!);
      setDayLoading(false);
      setDayError("");
      return;
    }
    const controller = new AbortController();
    let active = true;
    setDayLoading(true);
    setDayError("");
    void request<DayDetail>(`/api/statistics/day?date=${selectedDate}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (active) {
          dayCache.set(selectedDate, data);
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
  }, [selectedDate, reloadToken, dayCache]);

  useEffect(() => {
    const index = statistics.days.findIndex((day) => day.date === selectedDate);
    if (index >= 0) {
      setActiveIndex(index);
    }
  }, [selectedDate, statistics.days]);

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
    const currentToday = beijingDate();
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
    dayCache.delete(selectedDate);
    setReloadToken((t) => t + 1);
  };

  const { tooltip, setTooltip, tooltipProps, open } = useCellTooltip<{
    index: number;
    x: number;
    y: number;
  }>();
  const card = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const displayedRange = useRef("");
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const tooltipId = useId();
  const weeks = useMemo(() => makeWeeks(statistics.days), [statistics.days]);
  const firstWeekOffset = weeks[0]?.days.findIndex((day) => day !== null) ?? 0;
  const maxDaily = Math.max(1, ...statistics.days.map((day) => day.count));
  const inRangeCount = statistics.days.reduce((sum, day) => sum + day.count, 0);
  const activeDays = statistics.days.filter((day) => day.count > 0).length;
  const months = weeks.flatMap((week, index) => {
    const day =
      week.days.find((day) => day?.date.endsWith("-01")) ||
      week.days.find((day) => day?.date === statistics.start);
    return day ? [{ index, label: `${Number(day.date.slice(5, 7))}月` }] : [];
  });
  useLayoutEffect(() => {
    // 同一日期范围重复挂载布局效果时，保留已恢复的横向位置。
    const range = `${statistics.start}/${statistics.end}`;
    if (displayedRange.current === range) return;
    displayedRange.current = range;
    setActiveIndex(statistics.days.length - 1);
    setTooltip(null);
    const element = scroller.current;
    if (element)
      element.scrollLeft = Math.max(
        0,
        element.scrollWidth - element.clientWidth,
      );
  }, [statistics.start, statistics.end, statistics.days.length, setTooltip]);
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
  }, [autoRipple, reduceMotion, weeks.length, statistics.end]);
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
  }, [setTooltip]);
  function showTooltip(button: HTMLButtonElement, index: number) {
    const parent = card.current?.getBoundingClientRect();
    if (!parent) return;
    const bounds = button.getBoundingClientRect();
    setTooltip({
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
    const total = statistics.days.length;
    const steps: Record<string, number> = {
      ArrowLeft: -7,
      ArrowRight: 7,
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
    setSelectedDate(statistics.days[next].date);
    cells.current[next]?.focus();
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
  const tooltipDay = tooltip ? statistics.days[tooltip.index] : undefined;
  const metrics = [
    {
      value: statistics.totalPlans,
      suffix: "",
      label: "计划总数",
      icon: ListTodo,
      hint: "不含已删除和已搁置的计划，包含逾期未完成的计划。",
    },
    {
      value: statistics.completedPlans,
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
              <NumberFlow
                locales="zh-CN"
                value={metric.value}
                suffix={metric.suffix}
              />
            </dd>
          </div>
        ))}
      </dl>
      <section className="activity-card" ref={card} aria-label="完成活动">
        <header className="activity-heading">
          <div>
            <h2>完成活动</h2>
            <p>
              {rangeLabel} · <NumberFlow locales="zh-CN" value={inRangeCount} />{" "}
              项完成，
              <NumberFlow locales="zh-CN" value={activeDays} /> 个活跃日
            </p>
          </div>
          {yearControl}
        </header>
        <div
          className="activity-scroller"
          data-scroll-area="activity"
          ref={scroller}
          onScroll={() => {
            const element = document.activeElement;
            if (
              element instanceof HTMLButtonElement &&
              element.dataset.activityIndex !== undefined &&
              scroller.current?.contains(element)
            )
              showTooltip(element, Number(element.dataset.activityIndex));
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
              aria-label="按天完成热力图，左右方向键切换周，上下方向键切换天"
            >
              {weeks.map((week, column) => (
                <div className="heatmap-week" key={week.start}>
                  {week.days.map((day, row) => {
                    if (!day)
                      return (
                        <span
                          key={row}
                          className="heatmap-cell outside-range"
                          aria-hidden="true"
                        />
                      );
                    const index = column * 7 + row - firstWeekOffset;
                    return (
                      <Button
                        variant="ghost"
                        key={day.date}
                        className="heatmap-cell"
                        data-level={level(day.count, maxDaily)}
                        ref={(element) => {
                          cells.current[index] = element;
                        }}
                        tabIndex={activeIndex === index ? 0 : -1}
                        data-activity-index={index}
                        aria-label={`${longDate(day.date)}，完成${day.count}项计划`}
                        aria-describedby={
                          open && tooltip?.index === index
                            ? tooltipId
                            : undefined
                        }
                        onPointerEnter={(event) =>
                          showTooltip(event.currentTarget, index)
                        }
                        onPointerLeave={(event) => {
                          if (document.activeElement !== event.currentTarget)
                            setTooltip(null);
                        }}
                        onFocus={(event) => {
                          setActiveIndex(index);
                          showTooltip(event.currentTarget, index);
                        }}
                        onBlur={() => setTooltip(null)}
                        data-selected={
                          day.date === selectedDate ? "true" : undefined
                        }
                        onKeyDown={(event) => keyboard(event, index)}
                        onClick={(event) => {
                          lastInteraction.current = Date.now();
                          setActiveIndex(index);
                          showTooltip(event.currentTarget, index);
                          setSelectedDate(day.date);
                          if (!reduceMotion)
                            setRipple({
                              column,
                              row,
                              serial: ++rippleSerial.current,
                            });
                        }}
                      >
                        {rippleRing(column, row)}
                      </Button>
                    );
                  })}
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
        {tooltip && tooltipDay && (
          <div
            {...tooltipProps}
            className="popup-motion tooltip-motion activity-tooltip"
            role="tooltip"
            id={tooltipId}
            style={{ left: tooltip.x, top: tooltip.y }}
          >
            <strong>{longDate(tooltipDay.date)}</strong>
            <span>
              完成 <NumberFlow locales="zh-CN" value={tooltipDay.count} />{" "}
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
  const todayDate = beijingDate();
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
              共 <NumberFlow value={detail.total} /> 项 · 完成率{" "}
              <NumberFlow value={detail.rate} suffix="%" />
            </p>
          )}
        </div>
        <div className="activity-day-actions">
          <div className="segmented-control activity-day-nav-group">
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
        <span className="activity-col-count">
          <NumberFlow value={tasks.length} />
        </span>
      </div>
      <div className="activity-day-task-list">
        {tasks.length === 0 && (
          <div className="activity-day-list-empty">
            {completed ? "暂无已完成计划" : "全部计划均已完成"}
          </div>
        )}
        {tasks.map((task) => {
          const time = completed
            ? timeLabel(task.completedAt)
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
                    <span className="truncate" title={task.title}>
                      {task.title}
                    </span>
                  </span>
                  <div className="activity-day-task-badges">
                    <PlanBucketTag bucket={task.bucket} />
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
                  <TaskNotePreview
                    notes={task.notes}
                    className="activity-day-task-notes"
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
