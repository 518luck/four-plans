import {
  PLAN_BUCKETS,
  RECURRING_MAX_DAYS,
  TASK_IMPORTANCE_LEVELS,
  TASK_NOTES_LIMIT,
  TASK_TITLE_LIMIT,
} from "../../shared/contracts.ts";
import {
  addDays,
  beijingDate,
  inclusiveDays,
  taskDeadline,
} from "../../shared/planDates.mts";
import type {
  Task,
  TaskImportance,
  RecurringPlan,
  PlanStatistics,
  DayDetail,
  QuitProfile,
  QuitEvent,
  QuitEventKind,
} from "../../shared/contracts.ts";
export type Row = Record<string, unknown>;
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly upstreamStatus?: number;
  readonly upstreamCode?: number;
  readonly upstreamBody?: string;
  readonly upstreamRequestId?: string;
  readonly reason?: string;
  // Keep masking inputs off enumerable fields and JSON responses.
  readonly #secrets?: readonly string[];
  get secrets() {
    return this.#secrets;
  }

  constructor(
    status: number,
    message: string,
    code = "invalid",
    options: ErrorOptions & {
      upstreamStatus?: number;
      upstreamCode?: number;
      upstreamBody?: string;
      upstreamRequestId?: string;
      secrets?: readonly string[];
      reason?: string;
    } = {},
  ) {
    super(message, options);
    this.status = status;
    this.code = code;
    this.upstreamStatus = options.upstreamStatus;
    this.upstreamCode = options.upstreamCode;
    this.reason = options.reason;
    this.upstreamBody = options.upstreamBody;
    this.upstreamRequestId = options.upstreamRequestId;
    this.#secrets = options.secrets;
  }
}
export const bad = (message: string): never => {
  throw new HttpError(400, message);
};
export function conflict(): never {
  throw new HttpError(409, "计划已在其他窗口更新，请刷新后重试", "conflict");
}

export function text(value: unknown, fallback?: string): string {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "string") return bad("提交的数据格式不正确");
  return value;
}
export function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    return bad("缺少有效版本，请刷新页面");
  return value;
}
export function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") return bad("提交的数据格式不正确");
  return value;
}
export function taskImportance(value: unknown): TaskImportance {
  return (
    TASK_IMPORTANCE_LEVELS.find((level) => level === value) ??
    bad("重要程度需要是 1 至 5 星")
  );
}
export function reminderAdvance(value: unknown): number {
  if (value === undefined) return 0;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 120
  )
    return bad("提醒提前时间无效");
  return value;
}
export function parseTimestamp(value: unknown, label: string): string {
  const raw = text(value).trim();
  const ms = Date.parse(raw);
  if (!raw || !Number.isFinite(ms)) bad(`请选择有效的${label}`);
  return new Date(ms).toISOString();
}
export function quitProfileFromRow(row: Row): QuitProfile {
  return {
    startedAt: String(row.started_at),
    initialStartedAt: String(row.initial_started_at),
    cigarettesPerDay: Number(row.cigarettes_per_day),
    pricePerPack: Number(row.price_per_pack),
    cigarettesPerPack: Number(row.cigarettes_per_pack),
    longestStreakSeconds: Number(row.longest_streak_seconds || 0),
    relapseCount: Number(row.relapse_count || 0),
    updatedAt: String(row.updated_at),
  };
}
export function quitEventFromRow(row: Row): QuitEvent {
  return {
    id: String(row.id),
    kind: row.kind as QuitEventKind,
    triggerTag: String(row.trigger_tag || ""),
    notes: String(row.notes || ""),
    streakSeconds: Number(row.streak_seconds || 0),
    occurredAt: String(row.occurred_at),
    createdAt: String(row.created_at),
  };
}
export function parseDate(date: string): Date {
  const result = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    date.startsWith("0000") ||
    !Number.isFinite(result.getTime()) ||
    result.toISOString().slice(0, 10) !== date
  )
    bad("请选择有效的日期");
  return result;
}
export function taskFromRow(row: Row): Task {
  return {
    id: String(row.id),
    title: String(row.title),
    notes: String(row.notes),
    tagIds: JSON.parse(String(row.tag_ids)) as string[],
    bucket: row.bucket as Task["bucket"],
    date: String(row.scheduled_date),
    deadline: row.deadline ? String(row.deadline) : undefined,
    done: !!row.done,
    importance: Number(row.importance) as TaskImportance,
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    shelvedAt: row.shelved_at ? String(row.shelved_at) : undefined,
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined,
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    recurringId: row.recurring_id ? String(row.recurring_id) : undefined,
    completionDateEstimated: !!row.completion_date_estimated,
    reminderDate: row.reminder_date ? String(row.reminder_date) : undefined,
    reminderTime: row.reminder_time ? String(row.reminder_time) : undefined,
    reminderAdvance: row.reminder_advance ? Number(row.reminder_advance) : 0,
    remindedAt: row.reminded_at ? String(row.reminded_at) : undefined,
  };
}
export function goalFromRow(row: Row): RecurringPlan {
  return {
    id: String(row.id),
    title: String(row.title),
    notes: String(row.notes),
    start: String(row.start_date),
    end: String(row.end_date),
    status: row.status === "active" ? "active" : "stopped",
    effectiveDate: String(row.effective_date),
    trashedAt: row.trashed_at ? String(row.trashed_at) : undefined,
    shelvedAt: row.shelved_at ? String(row.shelved_at) : undefined,
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    generated: Number(row.generated || 0),
    completed: Number(row.completed || 0),
    missed: row.missed !== undefined ? Number(row.missed || 0) : undefined,
  };
}
function validatePlanText(plan: Pick<Task, "title" | "notes">, label: string) {
  plan.title = plan.title.trim();
  plan.notes = plan.notes.trim();
  if (!plan.title || [...plan.title].length > TASK_TITLE_LIMIT)
    bad(`${label}需要 1–${TASK_TITLE_LIMIT} 个字`);
  if ([...plan.notes].length > TASK_NOTES_LIMIT)
    bad(`备注最多 ${TASK_NOTES_LIMIT} 个字`);
}
export function validateTask(task: Task): void {
  if (task.reminderTime) {
    task.reminderDate ||= task.date;
    parseDate(task.reminderDate);
    task.reminderTime = task.reminderTime.trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(task.reminderTime)) {
      bad("提醒时间格式无效，请输入 HH:mm");
    }
  } else {
    task.reminderAdvance = 0;
    task.reminderDate = undefined;
  }
  validatePlanText(task, "计划标题");
  parseDate(task.date);
  if (!Object.hasOwn(PLAN_BUCKETS, task.bucket)) bad("计划类型无效");
}
export function validateGoal(plan: RecurringPlan): void {
  validatePlanText(plan, "目标");
  parseDate(plan.start);
  parseDate(plan.end);
  const days = inclusiveDays(plan.start, plan.end);
  if (days < 1 || days > RECURRING_MAX_DAYS)
    bad(`持续时间需要在 1–${RECURRING_MAX_DAYS} 天之间`);
}
export function statistics(tasks: Task[], now: Date, year = 0): PlanStatistics {
  const actualToday = beijingDate(now);
  let end = actualToday,
    start = addDays(end, -364);
  if (year) {
    start = `${String(year).padStart(4, "0")}-01-01`;
    end = `${String(year).padStart(4, "0")}-12-31`;
    if (end > actualToday) end = actualToday;
  }
  const result: PlanStatistics = {
    totalPlans: 0,
    completedPlans: 0,
    completionRate: 0,
    longestStreak: 0,
    currentStreak: 0,
    estimatedCompletions: 0,
    start,
    end,
    days: [],
    years: [],
  };
  const counts = new Map<string, number>();
  let earliestYear = Number(actualToday.slice(0, 4));
  for (const task of tasks) {
    if (task.deletedAt || task.shelvedAt) continue;
    result.totalPlans++;
    earliestYear = Math.min(earliestYear, Number(task.date.slice(0, 4)));
    if (!task.done) continue;
    result.completedPlans++;
    if (task.completionDateEstimated) result.estimatedCompletions++;
    if (!task.completedAt || !Number.isFinite(Date.parse(task.completedAt)))
      continue;
    const date = beijingDate(new Date(task.completedAt));
    if (date <= actualToday) {
      counts.set(date, (counts.get(date) || 0) + 1);
      earliestYear = Math.min(earliestYear, Number(date.slice(0, 4)));
    }
  }
  result.completionRate = result.totalPlans
    ? Math.round((result.completedPlans * 100) / result.totalPlans)
    : 0;
  let previous = "",
    run = 0;
  for (const date of [...counts.keys()].sort()) {
    run = previous === addDays(date, -1) ? run + 1 : 1;
    result.longestStreak = Math.max(result.longestStreak, run);
    previous = date;
  }
  let cursor = counts.has(actualToday) ? actualToday : addDays(actualToday, -1);
  while (counts.has(cursor)) {
    result.currentStreak++;
    cursor = addDays(cursor, -1);
  }
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const count = counts.get(date) || 0;
    result.days.push({ date, count });
  }
  for (let y = Number(actualToday.slice(0, 4)); y >= earliestYear; y--)
    result.years.push(y);
  return result;
}

/** A preview changes the column only. The task retains its saved bucket and date. */
export function taskPlacement(
  task: Task,
  date: string,
  recurringDate = date,
): Task["bucket"] | "trash" | "shelved" | null {
  if (task.shelvedAt) return "shelved";
  if (task.deletedAt) return "trash";
  if (task.bucket === "today" && task.recurringId)
    return task.date === recurringDate ? "today" : null;
  if (date < task.date) {
    const preview = task.bucket === "today" || task.bucket === "three";
    return preview && inclusiveDays(date, task.date) <= PLAN_BUCKETS.three.days
      ? "three"
      : null;
  }
  const remaining = inclusiveDays(date, taskDeadline(task));
  if (remaining < 1) return !task.done && !task.recurringId ? "trash" : null;
  if (remaining === 1) return "today";
  if (remaining <= PLAN_BUCKETS.three.days) return "three";
  if (remaining <= PLAN_BUCKETS.week.days) return "week";
  return "month";
}

export function dayDetail(
  tasks: Task[],
  date: string,
  recurringDate = date,
): DayDetail {
  const result: DayDetail = {
    date,
    completed: [],
    uncompleted: [],
    total: 0,
    rate: 0,
  };

  for (const task of tasks) {
    if (task.deletedAt || task.shelvedAt) continue;

    let compDate = "";
    if (task.done) {
      if (task.completedAt && Number.isFinite(Date.parse(task.completedAt))) {
        compDate = beijingDate(new Date(task.completedAt));
      }
      if (!compDate) compDate = task.date;
    }

    if (task.done && compDate === date) {
      result.completed.push(task);
      continue;
    }

    if (
      (!task.done || compDate > date) &&
      taskPlacement(task, date, recurringDate) === "today"
    )
      result.uncompleted.push(task);
  }

  result.total = result.completed.length + result.uncompleted.length;
  result.rate = result.total
    ? Math.round((result.completed.length * 100) / result.total)
    : 0;
  return result;
}
