import type {
  RecurringDayStatus,
  RecurringHistory,
  RecurringPlan,
  RecurringRecord,
} from "../../shared/contracts";
import { randomToken } from "./auth";
import {
  addDays,
  beijingDate,
  inclusiveDays,
} from "../../shared/planDates.mjs";
import {
  bad,
  boolean,
  conflict,
  goalFromRow,
  HttpError,
  integer,
  parseDate,
  text,
  validateGoal,
  type Row,
} from "./domain";

type DB = Pick<D1Database, "prepare" | "batch">;

export const recurringCutoffQuery =
  "SELECT value FROM settings WHERE key='recurring_cutoff_time'";
export const defaultRecurringCutoff = "08:00";

// A deleted check-in still has a scheduled day, just as in getRecurringHistory.
const periodTasks = `FROM recurring_occurrences o
 LEFT JOIN tasks t ON t.id=o.task_id AND t.deleted_at IS NULL
 WHERE o.plan_id=p.id AND o.scheduled_date BETWEEN p.start_date AND p.end_date`;
const goalSelect = `SELECT p.*,
 (SELECT COUNT(t.id) ${periodTasks}) AS generated,
 (SELECT COUNT(*) ${periodTasks} AND t.done=1) AS completed,
 (SELECT COUNT(*) ${periodTasks} AND COALESCE(t.done,0)=0 AND o.scheduled_date < ?) AS missed
 FROM recurring_plans p WHERE p.user_id=1`;

export async function loadRecurringSchedule(
  db: Pick<DB, "prepare">,
  now: Date,
) {
  const cutoffTime =
    (await db.prepare(recurringCutoffQuery).first<string>("value")) ??
    defaultRecurringCutoff;
  return { cutoffTime, date: recurringDay(now, cutoffTime) };
}

function recurringDay(now: Date, cutoffTime: string) {
  // Shifting the clock puts the configured cutoff at midnight for the date lookup.
  const [hours, minutes] = cutoffTime.split(":").map(Number);
  return beijingDate(new Date(now.getTime() - (hours * 60 + minutes) * 60_000));
}

export async function saveRecurringCutoffTime(
  db: DB,
  value: unknown,
  stamp: string,
) {
  const cutoffTime = readCutoffTime(value);
  const now = new Date(stamp);
  const previous = await loadRecurringSchedule(db, now);
  if (cutoffTime === previous.cutoffTime) return { cutoffTime };
  await db.batch(cutoffStatements(db, now, previous, cutoffTime));
  return { cutoffTime };
}

export function readCutoffTime(value: unknown) {
  const cutoffTime = text(value);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(cutoffTime))
    bad("请选择有效的过期时间");
  return cutoffTime;
}

export function cutoffStatements(
  db: DB,
  now: Date,
  previous: { date: string; cutoffTime: string },
  cutoffTime: string,
  afterClaim = false,
) {
  const stamp = now.toISOString();
  const nextDate = recurringDay(now, cutoffTime);
  // Keep the old cutoff for goals already in the trash. A cutoff change can
  // also return yesterday's goal to the board or expire it immediately.
  return [
    db
      .prepare(
        `INSERT INTO settings(key, value, updated_at) SELECT 'recurring_cutoff_time', ?, ? WHERE ${afterClaim ? "changes()=1" : "1"}
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
      )
      .bind(cutoffTime, stamp),
    db
      .prepare(
        `UPDATE recurring_plans SET trashed_at=CASE
         WHEN end_date >= ?1 THEN NULL
         WHEN end_date >= ?2 THEN ?3
         ELSE strftime('%Y-%m-%dT%H:%M:%fZ', date(end_date,'+1 day') || 'T' || ?4 || ':00+08:00')
       END
       WHERE user_id=1 AND status='active' AND changes()=1
         AND ((end_date < ?1 AND trashed_at IS NULL) OR (end_date >= ?1 AND trashed_at IS NOT NULL))`,
      )
      .bind(nextDate, previous.date, stamp, previous.cutoffTime),
  ];
}

export async function generateRecurringTasks(db: DB, now: Date): Promise<void> {
  const today = beijingDate(now),
    stamp = now.toISOString();
  // A single D1 transaction covers all missing occurrences and cursors. The trigger creates
  // its task only on the first occurrence insert; deleted tasks can never be recreated.
  await db.batch([
    db
      .prepare(
        `WITH RECURSIVE days(plan_id,day) AS (
  SELECT id,CASE WHEN generated_until='' THEN start_date ELSE date(generated_until,'+1 day') END FROM recurring_plans WHERE user_id=1 AND start_date<=? AND generated_until<?
  UNION ALL SELECT plan_id,date(day,'+1 day') FROM days WHERE day<?
 ) INSERT OR IGNORE INTO recurring_occurrences(plan_id,scheduled_date,task_id,created_at)
 SELECT d.plan_id,d.day,lower(hex(randomblob(12))),? FROM days d
 JOIN recurring_revisions r ON r.plan_id=d.plan_id AND r.effective_date=(SELECT MAX(effective_date) FROM recurring_revisions WHERE plan_id=d.plan_id AND effective_date<=d.day)
 WHERE d.day<=? AND r.status='active' AND d.day<=r.end_date`,
      )
      .bind(today, today, today, stamp, today),
    db
      .prepare(
        "UPDATE recurring_plans SET generated_until=? WHERE user_id=1 AND start_date<=? AND generated_until<?",
      )
      .bind(today, today, today),
  ]);
}

export async function listRecurringPlans(
  db: DB,
  recurringDate: string,
): Promise<RecurringPlan[]> {
  return (
    await db
      .prepare(goalSelect + " ORDER BY p.created_at DESC,p.id")
      .bind(recurringDate)
      .all<Row>()
  ).results.map(goalFromRow);
}

export async function createRecurringPlan(
  db: DB,
  now: Date,
  body: Record<string, unknown>,
): Promise<RecurringPlan> {
  const today = beijingDate(now);
  const stamp = now.toISOString();
  const start = text(body.start);
  const goal: RecurringPlan = {
    id: randomToken(12),
    title: text(body.title),
    notes: text(body.notes, ""),
    start,
    end: text(body.end),
    status: "active",
    effectiveDate: today,
    version: 1,
    createdAt: stamp,
    updatedAt: stamp,
    generated: start === today ? 1 : 0,
    completed: 0,
    missed: 0,
  };
  validateGoal(goal);
  if (goal.start < today) bad("开始日期不能早于今天");
  await db
    .prepare(
      "INSERT INTO recurring_plans(id,user_id,title,notes,start_date,end_date,status,effective_date,created_at,updated_at) VALUES(?,1,?,?,?,?,'active',?,?,?)",
    )
    .bind(
      goal.id,
      goal.title,
      goal.notes,
      goal.start,
      goal.end,
      goal.effectiveDate,
      stamp,
      stamp,
    )
    .run();
  await generateRecurringTasks(db, now);
  return goal;
}

export async function updateRecurringPlan(
  db: DB,
  now: Date,
  id: string,
  body: Record<string, unknown>,
): Promise<RecurringPlan> {
  const today = beijingDate(now);
  const stamp = now.toISOString();
  await generateRecurringTasks(db, now);
  const schedule = await loadRecurringSchedule(db, now);
  const version = integer(body.version);
  const row = await db
    .prepare(goalSelect + " AND p.id=?")
    .bind(schedule.date, id)
    .first<Row>();
  if (!row) throw new HttpError(404, "目标不存在", "not_found");
  const goal = goalFromRow(row);
  if (goal.version !== version) conflict();
  const tomorrow = addDays(today, 1);
  if (body.title !== undefined) goal.title = text(body.title);
  if (body.notes !== undefined) goal.notes = text(body.notes);
  if (body.end !== undefined && body.end !== goal.end) {
    if (goal.status === "stopped")
      throw new HttpError(409, "已停止的目标不能修改截止日期", "stopped");
    goal.end = text(body.end);
    goal.trashedAt = undefined;
    if (goal.end < tomorrow) bad("新的截止日期不能早于明天");
  }
  validateGoal(goal);
  if (goal.status === "active") goal.effectiveDate = tomorrow;
  goal.version++;
  goal.updatedAt = stamp;
  const result = await db
    .prepare(
      "UPDATE recurring_plans SET title=?,notes=?,end_date=?,effective_date=?,trashed_at=?,version=version+1,updated_at=? WHERE id=? AND user_id=1 AND version=?",
    )
    .bind(
      goal.title,
      goal.notes,
      goal.end,
      goal.effectiveDate,
      goal.trashedAt ?? null,
      stamp,
      id,
      version,
    )
    .run();
  if (!result.meta.changes) conflict();
  return goal;
}

export async function setRecurringShelved(
  db: DB,
  now: Date,
  id: string,
  version: number,
  shelved: boolean,
) {
  const stamp = now.toISOString();
  const { date } = await loadRecurringSchedule(db, now);
  const result = await db
    .prepare(
      `UPDATE recurring_plans SET shelved_at=?,trashed_at=?,status='stopped',effective_date=?,updated_at=?,version=version+1
     WHERE user_id=1 AND id=? AND version=? AND (status<>'active' OR end_date<?)
       AND (shelved_at IS NULL)=?`,
    )
    .bind(
      shelved ? stamp : null,
      shelved ? null : stamp,
      addDays(beijingDate(now), 1),
      stamp,
      id,
      version,
      date,
      Number(shelved),
    )
    .run();
  if (!result.meta.changes) conflict();
}

export async function restoreRecurringPlan(
  db: DB,
  now: Date,
  id: string,
  body: Record<string, unknown>,
): Promise<void> {
  const version = integer(body.version);
  const today = beijingDate(now);
  const { date: recurringDate } = await loadRecurringSchedule(db, now);
  const row = await db
    .prepare("SELECT * FROM recurring_plans WHERE id=? AND user_id=1")
    .bind(id)
    .first<Row>();
  if (!row) throw new HttpError(404, "目标不存在", "not_found");
  const plan = goalFromRow(row);
  if (plan.version !== version) conflict();
  if (plan.status === "active" && plan.end >= recurringDate)
    throw new HttpError(
      409,
      "只有回收站或搁置箱中的持久计划可以恢复",
      "not_in_trash",
    );
  const start = text(body.start);
  const end = text(body.end);
  validateGoal({ ...plan, start, end });
  if (start < today) bad("开始日期不能早于今天");

  // Complete the old period before resetting its generation cursor. Keep past
  // occurrences for check-in history and account-wide statistics.
  await generateRecurringTasks(db, now);
  const restorablePlan =
    "id=?1 AND user_id=1 AND version=?2 AND (status<>'active' OR end_date<?3)";
  const [, changed] = await db.batch([
    db
      .prepare(
        `DELETE FROM recurring_revisions WHERE plan_id=?1 AND effective_date>?4
         AND EXISTS (SELECT 1 FROM recurring_plans WHERE ${restorablePlan})`,
      )
      .bind(id, version, recurringDate, today),
    db
      .prepare(
        `UPDATE recurring_plans SET start_date=?4,end_date=?5,status='active',shelved_at=NULL,trashed_at=NULL,
         effective_date=?6,generated_until='',updated_at=?7,version=version+1
         WHERE ${restorablePlan}`,
      )
      .bind(id, version, recurringDate, start, end, today, now.toISOString()),
  ]);
  if (!changed.meta.changes) conflict();
}

export async function deleteRecurringPlan(
  db: DB,
  id: string,
  version: number,
  trashAt?: Date,
): Promise<void> {
  const schedule = trashAt && (await loadRecurringSchedule(db, trashAt));
  const target = `id=?1 AND user_id=1 AND shelved_at IS NULL AND version=?2${
    schedule
      ? ` AND (status<>'active' OR (end_date<?3 AND COALESCE((${recurringCutoffQuery}), ?4)=?5))`
      : ""
  }`;
  // Recheck the cutoff in the deletion batch in case it changed after the date lookup.
  const params = schedule
    ? [id, version, schedule.date, defaultRecurringCutoff, schedule.cutoffTime]
    : [id, version];
  const currentPlan = `EXISTS (SELECT 1 FROM recurring_plans WHERE ${target})`;
  const [, , , result] = await db.batch([
    db
      .prepare(
        `DELETE FROM tasks WHERE user_id=1 AND recurring_id=?1 AND ${currentPlan}`,
      )
      .bind(...params),
    db
      .prepare(
        `DELETE FROM recurring_occurrences WHERE plan_id=?1 AND ${currentPlan}`,
      )
      .bind(...params),
    db
      .prepare(
        `DELETE FROM recurring_revisions WHERE plan_id=?1 AND ${currentPlan}`,
      )
      .bind(...params),
    db.prepare(`DELETE FROM recurring_plans WHERE ${target}`).bind(...params),
  ]);
  if (!result.meta.changes) conflict();
}

export async function getRecurringHistory(
  db: DB,
  planId: string,
  now: Date,
): Promise<RecurringHistory> {
  const { date: today } = await loadRecurringSchedule(db, now);

  const planRow = await db
    .prepare("SELECT * FROM recurring_plans WHERE id=? AND user_id=1")
    .bind(planId)
    .first<Row>();
  if (!planRow) throw new HttpError(404, "目标不存在", "not_found");

  const revRows = (
    await db
      .prepare(
        "SELECT effective_date, status, end_date FROM recurring_revisions WHERE plan_id=? ORDER BY effective_date ASC",
      )
      .bind(planId)
      .all<Row>()
  ).results;

  const taskRows = (
    await db
      .prepare(
        "SELECT t.id, o.scheduled_date, t.done, t.version, t.completed_at FROM recurring_occurrences o JOIN tasks t ON t.id=o.task_id WHERE o.plan_id=? AND t.user_id=1 AND t.deleted_at IS NULL ORDER BY o.scheduled_date ASC",
      )
      .bind(planId)
      .all<Row>()
  ).results;

  const tasksByDate = new Map<
    string,
    { id: string; done: boolean; version: number; completedAt?: string }
  >();
  for (const t of taskRows) {
    tasksByDate.set(String(t.scheduled_date), {
      id: String(t.id),
      done: Boolean(t.done),
      version: Number(t.version),
      completedAt: t.completed_at ? String(t.completed_at) : undefined,
    });
  }

  const start = String(planRow.start_date);
  const end = String(planRow.end_date);
  const records: RecurringRecord[] = [];

  let nextRevision = 0;
  let revStatus = String(planRow.status);
  let revEnd = end;
  const days = inclusiveDays(start, end);
  for (let offset = 0; offset < days; offset++) {
    const cur = addDays(start, offset);
    while (
      nextRevision < revRows.length &&
      String(revRows[nextRevision].effective_date) <= cur
    ) {
      const revision = revRows[nextRevision++];
      revStatus = String(revision.status);
      revEnd = String(revision.end_date);
    }
    if (revStatus !== "active" || cur > revEnd) continue;

    const t = tasksByDate.get(cur);
    let status: RecurringDayStatus;
    if (t && t.done) {
      status = "completed";
    } else if (cur > today) {
      status = "upcoming";
    } else if (cur === today) {
      status = "pending";
    } else {
      status = "missed";
    }

    records.push({
      date: cur,
      status,
      done: t ? t.done : false,
      taskId: t?.id,
      version: t?.version,
      completedAt: t?.completedAt,
    });
  }

  let completedDays = 0;
  let missedDays = 0;
  let passedDays = 0;
  let longestStreak = 0;
  let run = 0;

  for (const r of records) {
    // Moving the cutoff later can put an existing check-in after the current day.
    if (r.status !== "upcoming") {
      passedDays++;
      if (r.status === "completed") {
        completedDays++;
        run++;
        if (run > longestStreak) longestStreak = run;
      } else if (r.status === "missed") {
        missedDays++;
        run = 0;
      } else if (r.status === "pending") {
        run = 0;
      }
    }
  }

  let currentStreak = 0;
  let startIdx = records.length - 1;
  while (startIdx >= 0 && records[startIdx].date > today) startIdx--;
  if (startIdx >= 0 && records[startIdx].status === "pending") startIdx--;
  for (let i = startIdx; i >= 0; i--) {
    if (records[i].status !== "completed") break;
    currentStreak++;
  }

  return {
    planId,
    totalDays: records.length,
    passedDays,
    completedDays,
    missedDays,
    currentStreak,
    longestStreak,
    records,
  };
}

export async function checkInRecurringPlan(
  db: DB,
  now: Date,
  planId: string,
  body: Record<string, unknown>,
): Promise<RecurringHistory> {
  const { date: today } = await loadRecurringSchedule(db, now);
  const stamp = now.toISOString();
  const targetDate = text(body.date);
  parseDate(targetDate);

  const planRow = await db
    .prepare("SELECT * FROM recurring_plans WHERE id=? AND user_id=1")
    .bind(planId)
    .first<Row>();
  if (!planRow) throw new HttpError(404, "目标不存在", "not_found");

  const start = String(planRow.start_date);
  const end = String(planRow.end_date);
  if (targetDate < start || targetDate > end) {
    bad("打卡日期超出目标计划周期");
  }
  const revision = await db
    .prepare(
      "SELECT status,end_date FROM recurring_revisions WHERE plan_id=? AND effective_date<=? ORDER BY effective_date DESC LIMIT 1",
    )
    .bind(planId, targetDate)
    .first<Row>();
  if (
    !revision ||
    revision.status !== "active" ||
    targetDate > String(revision.end_date)
  ) {
    bad("该日期不在有效打卡周期内");
  }

  if (targetDate <= today) await generateRecurringTasks(db, now);
  const occurrence = await db
    .prepare(
      "SELECT task_id FROM recurring_occurrences WHERE plan_id=? AND scheduled_date=?",
    )
    .bind(planId, targetDate)
    .first<Row>();

  const existing = await db
    .prepare("SELECT * FROM tasks WHERE id=? AND user_id=1")
    .bind(occurrence ? String(occurrence.task_id) : "")
    .first<Row>();
  if (
    targetDate > today &&
    (!existing?.done || existing.deleted_at || body.done !== false)
  ) {
    bad("不能为未来日期打卡");
  }
  if (!existing) {
    throw new HttpError(409, "这次打卡记录已永久删除，无法恢复", "purged");
  }

  let nextDone: boolean;
  if (body.done !== undefined) {
    nextDone = boolean(body.done);
  } else {
    nextDone = !existing.done;
  }

  const result = await db
    .prepare(
      "UPDATE tasks SET done=?,completed_at=CASE WHEN ?=1 THEN COALESCE(completed_at,?) ELSE NULL END,completion_date_estimated=0,deleted_at=NULL,updated_at=?,version=version+1 WHERE id=? AND user_id=1",
    )
    .bind(nextDone ? 1 : 0, nextDone ? 1 : 0, stamp, stamp, existing.id)
    .run();
  if (!result.meta.changes) {
    throw new HttpError(409, "这次打卡记录已永久删除，无法恢复", "purged");
  }

  return getRecurringHistory(db, planId, now);
}
