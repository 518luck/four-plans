import { useCellTooltip } from "./useCellTooltip";
import PageLoading from "./PageLoading";
import { addDays, inclusiveDays } from "../../shared/planDates.mts";
import { dateLabel } from "./dateLabels";
import { Progress } from "@/components/ui/progress";
import ConfirmDialog from "./ConfirmDialog";
import RecurringPlanEditor from "./RecurringPlanEditor";
import TaskNotePreview from "./TaskNotePreview";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  useState,
  useEffect,
  useRef,
  type KeyboardEvent,
  type CSSProperties,
  type Ref,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "cn";
import { RecurringIcon } from "./icons";
import {
  Plus,
  FileText,
  Repeat2,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  LoaderCircle,
} from "lucide-react";
import {
  getRecurringRecords,
  checkinRecurring,
  type RecurringPlan,
  type RecurringHistory,
  type RecurringRecord,
  type RecurringDayStatus,
} from "./api";
import "./recurring.css";

function showScrollbarOnScroll(el: HTMLDivElement | null) {
  if (!el) return;
  let timer: number | undefined;
  const onScroll = () => {
    el.classList.add("is-scrolling");
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      el.classList.remove("is-scrolling");
    }, 900);
  };

  el.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    el.removeEventListener("scroll", onScroll);
    window.clearTimeout(timer);
    el.classList.remove("is-scrolling");
  };
}

export interface RecurringPlanActions {
  busy: boolean;
  onSave: (
    plan: RecurringPlan | null,
    input: Record<string, unknown>,
  ) => Promise<boolean>;
  onDelete: (plan: RecurringPlan) => Promise<boolean>;
  onReloadBoard?: () => void;
}

type RecurringDetailView = "records" | "plan";

export default function RecurringPanel({
  plans,
  recurringDate,
  loading = false,
  busy,
  onSave,
  onDelete,
  onReloadBoard,
}: RecurringPlanActions & {
  plans?: RecurringPlan[];
  recurringDate: string;
  loading?: boolean;
}) {
  const reduced = useReducedMotion();
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<{
    id: string;
    view: RecurringDetailView;
    draft: RecurringPlan | null;
  } | null>(null);
  const [deleting, setDeleting] = useState<RecurringPlan | null>(null);

  const requestEditorClose = useRef<() => void>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 通过原生非 passive 事件监听彻底阻止滚轮导致的页面向下滚动，并将垂直滚轮转化为横轨滚动
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;

    const onWheel = (e: globalThis.WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        if (el.scrollWidth > el.clientWidth) {
          e.preventDefault();
          el.scrollLeft += e.deltaY;
        }
      }
    };

    const cleanupScrollbar = showScrollbarOnScroll(el);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cleanupScrollbar?.();
      el.removeEventListener("wheel", onWheel);
    };
  }, [plans]);

  const handleScrollTrack = (direction: "left" | "right") => {
    if (!listRef.current) return;
    const offset = direction === "left" ? -280 : 280;
    listRef.current.scrollBy({ left: offset, behavior: "smooth" });
  };

  const deletingPlan = plans?.find(
    (plan) => plan.id === deleting?.id && plan.version === deleting.version,
  );

  function openDetail(plan: RecurringPlan, view: RecurringDetailView) {
    setDetail({ id: plan.id, view, draft: view === "plan" ? plan : null });
  }

  const statusLabel = (plan: RecurringPlan) => {
    if (plan.start > recurringDate) return "尚未开始";
    if (plan.effectiveDate > recurringDate) return "明日起更新";
    return "进行中";
  };

  return (
    <motion.section
      className="plan-page"
      aria-label="持久计划"
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
    >
      {plans && (
        <header className="recurring-page-actions">
          {plans.length > 1 && (
            <div className="track-scroll-arrows">
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                onClick={() => handleScrollTrack("left")}
                title="向左滚动计划列表"
                aria-label="向左滚动计划列表"
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                onClick={() => handleScrollTrack("right")}
                title="向右滚动计划列表"
                aria-label="向右滚动计划列表"
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            type="button"
            aria-label="新建持久计划"
            disabled={busy}
            onClick={() => setCreating(true)}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            新建
          </Button>
        </header>
      )}

      {creating && (
        <RecurringPlanEditor
          plan={null}
          busy={busy}
          onClose={() => setCreating(false)}
          onSave={(input) => onSave(null, input)}
        />
      )}

      {!plans && loading ? (
        <PageLoading>正在读取持久计划…</PageLoading>
      ) : !plans ? (
        <div className="plan-empty-state">
          暂时无法读取目标，请返回计划后重试。
        </div>
      ) : !plans.length ? (
        <div className="plan-empty-state">
          <RecurringIcon size={28} />
          <h2>暂无进行中的持久计划</h2>
        </div>
      ) : (
        <section aria-label="持久计划列表">
          <div
            ref={listRef}
            className="recurring-list"
            data-scroll-area="recurring"
          >
            {plans.map((plan) => {
              const status = statusLabel(plan);
              const open = detail?.id === plan.id;
              const draft = open ? detail.draft : null;
              const totalDays = inclusiveDays(plan.start, plan.end);
              const completed = plan.completed || 0;
              const missed = plan.missed || 0;
              const completedPercent = Math.min(
                100,
                (completed * 100) / totalDays,
              );
              const missedPercent = Math.min(
                100 - completedPercent,
                (missed * 100) / totalDays,
              );

              return (
                <Dialog
                  key={plan.id}
                  open={open}
                  onOpenChange={(nextOpen, event) => {
                    if (nextOpen) openDetail(plan, "records");
                    else if (busy || requestEditorClose.current) {
                      event.cancel();
                      if (!busy) requestEditorClose.current?.();
                    } else setDetail(null);
                  }}
                >
                  <article className="recurring-card">
                    <DialogTrigger
                      render={
                        <Button
                          variant="link"
                          className="absolute inset-0 size-full"
                        />
                      }
                      aria-label={`查看详情：${plan.title}`}
                    />
                    <header>
                      <span className="recurring-symbol">
                        <Repeat2 size={18} />
                      </span>
                      <div className="recurring-card-header-main">
                        <h2>{plan.title}</h2>
                        <span className="recurring-status">{status}</span>
                      </div>
                    </header>

                    <div className="recurring-notes">
                      {plan.notes && (
                        <TaskNotePreview
                          notes={plan.notes}
                          className="m-0 truncate"
                        />
                      )}
                    </div>

                    <div className="recurring-dates">
                      {plan.start.replaceAll("-", "/")} —{" "}
                      {plan.end.replaceAll("-", "/")}
                      <span>{totalDays} 天</span>
                    </div>

                    <div className="recurring-progress-summary">
                      <div className="recurring-progress-stats">
                        <span className="stat-completed">
                          已完成 <strong>{completed}</strong> / {totalDays} 天
                        </span>
                        {missed > 0 ? (
                          <span className="stat-missed">
                            漏打卡 <strong>{missed}</strong> 天
                          </span>
                        ) : (
                          <span className="stat-all-good">暂无漏卡</span>
                        )}
                      </div>
                      <span className="stat-rate">
                        {Math.round(completedPercent)}%
                      </span>
                    </div>

                    <Progress
                      value={Math.min(completed, totalDays)}
                      max={totalDays}
                      aria-label="目标进度"
                      getAriaValueText={() =>
                        `已完成 ${completed} 天，漏打卡 ${missed} 天`
                      }
                      trackSupplement={
                        <span
                          aria-hidden="true"
                          className="h-full bg-muted-foreground/40"
                          style={{ width: `${missedPercent}%` }}
                        />
                      }
                    />

                    <footer>
                      <Button
                        variant="ghost"
                        disabled={busy}
                        aria-label={`计划内容：${plan.title}`}
                        onClick={() => openDetail(plan, "plan")}
                      >
                        <FileText data-icon="inline-start" aria-hidden="true" />
                        计划内容
                      </Button>
                      <Button
                        variant="ghost"
                        type="button"
                        className="ml-auto"
                        aria-label={`删除持久计划：${plan.title}`}
                        disabled={busy}
                        onClick={() => setDeleting(plan)}
                      >
                        <Trash2 data-icon="inline-start" aria-hidden="true" />
                        删除
                      </Button>
                    </footer>
                  </article>
                  <RecurringPlanDetails
                    editorRef={requestEditorClose}
                    plan={plan}
                    draft={draft}
                    view={open ? detail.view : "records"}
                    totalDays={totalDays}
                    todayDate={recurringDate}
                    busy={busy}
                    onViewChange={(view) =>
                      setDetail({
                        id: plan.id,
                        view,
                        draft: draft ?? (view === "plan" ? plan : null),
                      })
                    }
                    onClose={() => setDetail(null)}
                    onSave={onSave}
                    onReloadBoard={onReloadBoard}
                  />
                </Dialog>
              );
            })}
          </div>
        </section>
      )}

      {deletingPlan && (
        <ConfirmDialog
          title={`删除「${deletingPlan.title}」？`}
          description="这项持久计划、它生成的每日任务和打卡记录都会永久删除。"
          action="永久删除"
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            if (!(await onDelete(deletingPlan))) return;
            recurringRecordsCache.delete(deletingPlan.id);
            setDetail((current) =>
              current?.id === deletingPlan.id ? null : current,
            );
            setDeleting(null);
          }}
        />
      )}
    </motion.section>
  );
}

function RecurringPlanDetails({
  editorRef,
  plan,
  draft,
  view,
  totalDays,
  todayDate,
  busy,
  onViewChange,
  onClose,
  onSave,
  onReloadBoard,
}: {
  editorRef: Ref<() => void>;
  plan: RecurringPlan;
  draft: RecurringPlan | null;
  view: RecurringDetailView;
  totalDays: number;
  todayDate: string;
  busy: boolean;
  onViewChange: (view: RecurringDetailView) => void;
  onClose: () => void;
  onSave: RecurringPlanActions["onSave"];
  onReloadBoard?: () => void;
}) {
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);

  return (
    <DialogContent
      ref={setDialog}
      size="lg"
      className="diary-dialog recurring-detail"
      showCloseButton={false}
    >
      <Tabs
        value={view}
        className="h-full min-h-0 gap-0"
        onValueChange={(value) => {
          if (value === "records" || value === "plan") onViewChange(value);
        }}
      >
        <DialogHeader className="recurring-detail-header">
          <DialogTitle className="truncate text-sm">{plan.title}</DialogTitle>
          <TabsList className="recurring-detail-tabs" aria-label="持久计划详情">
            <TabsTrigger value="records">打卡记录</TabsTrigger>
            <TabsTrigger value="plan">计划内容</TabsTrigger>
          </TabsList>
          <div ref={setToolbar} hidden={view !== "plan"} />
          <DialogClose
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={busy ? "正在保存计划" : "关闭详情"}
                disabled={busy}
              />
            }
          >
            {busy ? (
              <LoaderCircle className="spin" aria-hidden="true" />
            ) : (
              <X aria-hidden="true" />
            )}
          </DialogClose>
        </DialogHeader>
        <TabsContent value="records" className="recurring-detail-body">
          <PunchInWallSection
            plan={plan}
            totalDays={totalDays}
            todayDate={todayDate}
            onReloadBoard={onReloadBoard}
          />
        </TabsContent>
        <TabsContent value="plan" className="min-h-0" keepMounted>
          {draft && (
            <RecurringPlanEditor
              ref={editorRef}
              plan={draft}
              embeddedDialog={dialog}
              toolbarContainer={toolbar}
              busy={busy}
              onClose={onClose}
              onSave={async (input) => {
                const saved = await onSave(draft, input);
                if (!saved) onViewChange("plan");
                return saved;
              }}
            />
          )}
        </TabsContent>
      </Tabs>
    </DialogContent>
  );
}

// 重新打开详情时先显示上次读取的记录，再同步最新数据。
const recurringRecordsCache = new Map<string, RecurringHistory>();
const weekdays = ["一", "二", "三", "四", "五", "六", "日"];

function PunchInWallSection({
  plan,
  totalDays,
  todayDate,
  onReloadBoard,
}: {
  plan: RecurringPlan;
  totalDays: number;
  todayDate: string;
  onReloadBoard?: () => void;
}) {
  const [history, setHistory] = useState<RecurringHistory | null>(
    () => recurringRecordsCache.get(plan.id) ?? null,
  );
  const [isFetching, setIsFetching] = useState(false);
  const [checkingDate, setCheckingDate] = useState<string | null>(null);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const historyRequest = useRef(0);
  const checking = useRef(false);
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const wall = useRef<HTMLDivElement>(null);
  const { tooltip, setTooltip, tooltipProps } = useCellTooltip<{
    record: RecurringRecord;
    x: number;
    y: number;
  }>();

  useEffect(() => {
    setTooltip(null);
    setError("");

    let active = true;
    const requestId = ++historyRequest.current;
    setIsFetching(true);
    void getRecurringRecords(plan.id)
      .then((res) => {
        if (!active || requestId !== historyRequest.current) return;
        recurringRecordsCache.set(plan.id, res);
        setHistory(res);
      })
      .catch((err) => {
        if (active && requestId === historyRequest.current)
          setError(err instanceof Error ? err.message : "读取打卡记录失败");
      })
      .finally(() => {
        if (active && requestId === historyRequest.current)
          setIsFetching(false);
      });

    return () => {
      active = false;
    };
    // A new plan object comes from an authoritative board refresh, including
    // changes from another window that leave the plan's own version unchanged.
  }, [plan, todayDate, retry, setTooltip]);

  const handleCheckin = async (record: RecurringRecord) => {
    if (checking.current || record.status === "upcoming") {
      return;
    }
    checking.current = true;
    ++historyRequest.current;
    setIsFetching(false);
    setError("");
    const nextDone = record.status !== "completed";
    setCheckingDate(record.date);
    try {
      const updated = await checkinRecurring(plan.id, record.date, nextDone);
      recurringRecordsCache.set(plan.id, updated);
      setHistory(updated);
      onReloadBoard?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "打卡失败，请重试");
    } finally {
      checking.current = false;
      setCheckingDate(null);
    }
  };

  const weekOffset = (new Date(plan.start).getUTCDay() + 6) % 7;
  const weekCount = Math.ceil((weekOffset + totalDays) / 7);
  const showDates = weekCount <= 6;
  const records = new Map(
    history?.records.map((record) => [record.date, record]),
  );
  const calendarWeeks = Array.from({ length: weekCount }, (_, week) =>
    weekdays.map((_, weekday) => {
      const offset = week * 7 + weekday - weekOffset;
      return offset >= 0 && offset < totalDays
        ? addDays(plan.start, offset)
        : null;
    }),
  );
  const completionRate = history?.passedDays
    ? Math.round((history.completedDays / history.passedDays) * 100)
    : 0;

  const metrics = [
    { label: "达成率", value: `${completionRate}%` },
    { label: "已打卡", value: history?.completedDays },
    {
      label: "漏打卡",
      value: history?.missedDays,
      highlight: Boolean(history?.missedDays),
    },
    { label: "当前连续", value: history?.currentStreak },
    { label: "最长连续", value: history?.longestStreak },
  ];

  const showCellTooltip = (
    button: HTMLButtonElement,
    record: RecurringRecord,
  ) => {
    const area = wall.current?.getBoundingClientRect();
    if (!area) return;
    const rect = button.getBoundingClientRect();
    setTooltip({
      record,
      x: rect.left + rect.width / 2 - area.left,
      y: rect.top - area.top - 8,
    });
  };

  const handleCellMouseLeave = () => {
    setTooltip(null);
  };

  const focusDate =
    history?.records.find((record) => record.date === activeDate)?.date ??
    history?.records.find((record) => record.date === todayDate)?.date ??
    history?.records.at(-1)?.date;

  const handleCellKeyboard = (
    event: KeyboardEvent<HTMLButtonElement>,
    date: string,
  ) => {
    if (!history?.records.length) return;
    if (event.key === "Escape") {
      setTooltip(null);
      return;
    }
    const horizontalStep = showDates ? 1 : 7;
    const verticalStep = showDates ? 7 : 1;
    const steps: Record<string, number> = {
      ArrowLeft: -horizontalStep,
      ArrowRight: horizontalStep,
      ArrowUp: -verticalStep,
      ArrowDown: verticalStep,
    };
    let target: string;
    if (event.key === "Home") target = history.records[0].date;
    else if (event.key === "End") target = history.records.at(-1)!.date;
    else if (event.key in steps) {
      const step = steps[event.key];
      const first = history.records[0].date;
      const last = history.records.at(-1)!.date;
      target = addDays(date, step);
      while (target >= first && target <= last && !cells.current.has(target))
        target = addDays(target, step);
      if (target < first || target > last) {
        event.preventDefault();
        return;
      }
    } else return;
    event.preventDefault();
    setActiveDate(target);
    cells.current.get(target)?.focus();
    cells.current
      .get(target)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const statusName = (status: RecurringDayStatus) => {
    switch (status) {
      case "completed":
        return "已打卡";
      case "missed":
        return "漏打卡";
      case "pending":
        return "今日待打卡";
      case "upcoming":
        return "未开始";
    }
  };

  const actionHint = (record: RecurringRecord) => {
    if (record.status === "missed") return "点击直接补卡";
    if (record.status === "completed") return "点击取消打卡";
    if (record.status === "pending") return "点击完成今日打卡";
    if (record.status === "upcoming") return "未来日期，暂不可打卡";
    return "";
  };

  return (
    <div className="punch-wall-card" ref={wall}>
      {(history || !error) && (
        <dl className="punch-wall-metrics" aria-label="打卡统计">
          {metrics.map((metric, index) => (
            <div
              key={metric.label}
              className={cn("punch-metric", metric.highlight && "has-missed")}
            >
              <dt>{metric.label}</dt>
              <dd>
                {history ? (
                  <>
                    <strong>{metric.value}</strong>
                    {index !== 0 && <span>天</span>}
                  </>
                ) : (
                  <span className="metric-skeleton-val" aria-hidden="true" />
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <section className="punch-calendar-panel" aria-label="打卡记录">
        <header className="punch-calendar-header">
          <h3>打卡记录</h3>
          {isFetching && (
            <span className="punch-wall-syncing" role="status">
              <LoaderCircle size={13} className="spin" aria-hidden="true" />
              {history ? "更新中" : "加载中"}
            </span>
          )}
          {!isFetching && history && (
            <span>
              已过 {history.passedDays} / {history.totalDays} 天
            </span>
          )}
        </header>

        {error && (
          <div className="punch-wall-loading" role="alert">
            <p>{error}</p>
            <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
              重新读取
            </Button>
          </div>
        )}

        {(history || !error) && (
          <>
            <div
              className="punch-calendar-scroll"
              onScroll={handleCellMouseLeave}
            >
              <div
                className={cn("punch-calendar", showDates && "show-dates")}
                style={{ "--punch-weeks": weekCount } as CSSProperties}
                role="group"
                aria-label="按天打卡记录，使用方向键移动"
                aria-hidden={!history}
              >
                <div className="punch-weekdays" aria-hidden="true">
                  {weekdays.map((weekday) => (
                    <span key={weekday}>{weekday}</span>
                  ))}
                </div>
                <div className="punch-weeks">
                  {calendarWeeks.map((week, index) => (
                    <div className="punch-week" key={index}>
                      {week.map((date, dayIndex) => {
                        const day = date ? records.get(date) : undefined;
                        // 无记录的日期保留位置，避免计划调整后星期错位。
                        if (!day) {
                          return (
                            <span
                              key={date ?? dayIndex}
                              className={cn(
                                "punch-day",
                                !history && date && "skeleton-cell",
                              )}
                              aria-hidden="true"
                            />
                          );
                        }

                        const dayOfMonth = Number(day.date.slice(8));
                        const label =
                          day.date === plan.start || dayOfMonth === 1
                            ? `${Number(day.date.slice(5, 7))}/${dayOfMonth}`
                            : dayOfMonth;
                        return (
                          <Button
                            variant="ghost"
                            key={day.date}
                            type="button"
                            className="punch-day"
                            data-status={day.status}
                            data-today={day.date === todayDate || undefined}
                            data-checking={
                              checkingDate === day.date || undefined
                            }
                            ref={(button) => {
                              if (button) cells.current.set(day.date, button);
                              else cells.current.delete(day.date);
                            }}
                            tabIndex={day.date === focusDate ? 0 : -1}
                            aria-disabled={
                              day.status === "upcoming" || checkingDate !== null
                            }
                            onClick={() => void handleCheckin(day)}
                            onKeyDown={(event) =>
                              handleCellKeyboard(event, day.date)
                            }
                            onFocus={(event) => {
                              setActiveDate(day.date);
                              showCellTooltip(event.currentTarget, day);
                            }}
                            onBlur={handleCellMouseLeave}
                            onMouseEnter={(event) =>
                              showCellTooltip(event.currentTarget, day)
                            }
                            onMouseLeave={handleCellMouseLeave}
                            aria-label={`${day.date}，${statusName(day.status)}`}
                          >
                            {showDates && label}
                          </Button>
                        );
                      })}
                    </div>
                  ))}
                </div>
                {!showDates && (
                  <div className="punch-months" aria-hidden="true">
                    {calendarWeeks.map((week, index) => {
                      const start =
                        week.find((date) => date?.endsWith("-01")) ??
                        week.find((date) => date === plan.start);
                      return (
                        start && (
                          <span key={start} style={{ gridColumn: index + 1 }}>
                            {Number(start.slice(5, 7))}月
                          </span>
                        )
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {history && (
              <footer className="punch-wall-footer">
                <div className="punch-legend">
                  <span>
                    <i className="punch-swatch" data-status="completed" />
                    已打卡
                  </span>
                  <span>
                    <i className="punch-swatch" data-status="missed" />
                    漏打卡
                  </span>
                  <span>
                    <i className="punch-swatch" data-status="pending" />
                    今日待打卡
                  </span>
                  <span>
                    <i className="punch-swatch" data-status="upcoming" />
                    未开始
                  </span>
                </div>
              </footer>
            )}
          </>
        )}
      </section>

      {tooltip && (
        <div
          {...tooltipProps}
          className="popup-motion tooltip-motion punch-tooltip"
          aria-hidden="true"
          style={{
            left: `clamp(5.5rem, ${tooltip.x}px, 100% - 5.5rem)`,
            top: tooltip.y,
          }}
        >
          <strong>{dateLabel(tooltip.record.date, true)}</strong>
          <span>
            {statusName(tooltip.record.status)} · {actionHint(tooltip.record)}
          </span>
        </div>
      )}

      {plan.notes.trim() && (
        <Collapsible className="punch-notes">
          <CollapsibleTrigger
            render={
              <Button variant="ghost" className="w-full justify-between" />
            }
          >
            计划说明
            <ChevronDown data-icon="inline-end" aria-hidden="true" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <TaskNotePreview notes={plan.notes} className="punch-wall-notes" />
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
