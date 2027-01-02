import type {
  MascotDiaryEntry,
  MascotDiarySchedule,
  MascotDiarySettings,
  ScheduledChatNotice,
} from "../../shared/contracts";
import { diaryNextRun, nextChatRun } from "../../shared/chatSchedule.mjs";
import { logger } from "../../shared/logger";
import { beijingDate } from "../../shared/planDates.mjs";
import { trimmedDiaryContent } from "./diaryNotes";
import { bad, HttpError } from "./domain";
import { httpErrorFields } from "./http";
import { visibleDiaryDraft } from "./mascotDiary";
import { writeMascotDiary } from "./mascotDiaryWriter";
import { sendScheduledReminders } from "./reminders";
import { runDueChats } from "./scheduledChats";

type DB = Pick<D1Database, "prepare" | "batch">;

export async function recentDiaryEntries(db: DB, now: Date) {
  const { results } = await db
    .prepare(
      `SELECT date, content, source FROM mascot_diary_drafts WHERE date <= ?1 AND ${visibleDiaryDraft}
       UNION ALL
       SELECT note_key AS date, content, 'saved' FROM mascot_notes
       WHERE note_key <= ?1 AND ${trimmedDiaryContent} <> ''
       ORDER BY date DESC LIMIT 10`,
    )
    .bind(beijingDate(now))
    .all<MascotDiaryEntry>();
  return results;
}

// A model call times out after 15 seconds. Allow a manual retry if the Worker
// stopped before recording the result of the attempt.
function diaryRunCutoff(now: Date) {
  return new Date(now.getTime() - 60_000).toISOString();
}

export async function getDiarySchedule(
  db: DB,
  now: Date,
): Promise<MascotDiarySchedule> {
  const date = beijingDate(now);
  const row = await db
    .prepare(
      `SELECT (SELECT value FROM settings WHERE key = 'mascot_diary_schedule') AS config,
        CASE WHEN EXISTS (SELECT 1 FROM mascot_notes WHERE note_key = ?1) THEN 'saved'
        WHEN EXISTS (SELECT 1 FROM mascot_diary_drafts WHERE date = ?1 AND source = 'ai') THEN 'ai'
        ELSE COALESCE((SELECT CASE WHEN value = 'running' AND updated_at <= ?2 THEN 'failed' ELSE value END
          FROM settings WHERE key = 'mascot_diary_run' AND date(updated_at, '+8 hours') = ?1), 'idle')
        END AS state`,
    )
    .bind(date, diaryRunCutoff(now))
    .first<{ config: string | null; state: MascotDiarySchedule["state"] }>();
  const config = row?.config
    ? JSON.parse(row.config)
    : { enabled: false, time: "22:00" };
  return { ...config, date, state: row?.state ?? "idle" };
}

export async function saveDiarySchedule(
  db: DB,
  now: Date,
  settings: MascotDiarySettings,
) {
  if (settings.rule?.repeat === "once") {
    const next = nextChatRun({ ...settings.rule, time: settings.time }, now);
    if (!next) return bad("请选择未来的运行时间");
    const today = await getDiarySchedule(db, now);
    if (settings.rule.date === today.date && today.state !== "idle")
      return bad("今天已运行过任务或保存过日记，请选择其他日期");
  }
  await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at) VALUES ('mascot_diary_schedule', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(JSON.stringify(settings), now.toISOString())
    .run();
  return getDiarySchedule(db, now);
}

export async function runDiaryTask(
  db: DB,
  now: Date,
  trigger: "manual" | "scheduled",
) {
  const schedule = await getDiarySchedule(db, now);
  if (
    schedule.state !== "idle" &&
    !(trigger === "manual" && schedule.state === "failed")
  )
    return schedule;
  if (trigger === "scheduled") {
    const next = diaryNextRun(schedule);
    if (!next || Date.parse(next) > now.getTime()) return schedule;
  }
  // Keep the daily claim separate from diary content. A scheduled failure
  // must not call the provider again on every minute tick.
  const stamp = now.toISOString();
  const claimed = await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at)
       SELECT 'mascot_diary_run', 'running', ?1
       WHERE NOT EXISTS (SELECT 1 FROM mascot_notes WHERE note_key = ?2)
         AND NOT EXISTS (SELECT 1 FROM mascot_diary_drafts WHERE date = ?2 AND source = 'ai')
       ON CONFLICT(key) DO UPDATE SET value = 'running', updated_at = excluded.updated_at
       WHERE date(settings.updated_at, '+8 hours') < ?2
          OR (?3 AND (settings.value = 'failed' OR settings.updated_at <= ?4))
       RETURNING key`,
    )
    .bind(
      stamp,
      schedule.date,
      Number(trigger === "manual"),
      diaryRunCutoff(now),
    )
    .first();
  if (!claimed) return getDiarySchedule(db, now);

  let written = false;
  try {
    const result = await writeMascotDiary(db, schedule);
    written = result.written;
    if (!result.written)
      logger.warn({
        event: "diary.generation_failed",
        date: schedule.date,
        trigger,
        reason: result.reason,
      });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    logger.warn({
      event: "diary.generation_failed",
      date: schedule.date,
      trigger,
      ...httpErrorFields(error),
    });
  } finally {
    await db
      .prepare(
        "UPDATE settings SET value = ? WHERE key = 'mascot_diary_run' AND updated_at = ?",
      )
      .bind(written ? "ai" : "failed", stamp)
      .run();
  }
  if (
    written &&
    trigger === "scheduled" &&
    schedule.notification &&
    schedule.notification !== "off"
  ) {
    await db
      .prepare(
        `UPDATE mascot_diary_drafts SET notify = 1 WHERE date = ?1
       AND source = 'ai' AND (?2 OR content IS NOT (
         SELECT content FROM mascot_diary_drafts WHERE source = 'ai' AND date < ?1 ORDER BY date DESC LIMIT 1
       ))`,
      )
      .bind(schedule.date, Number(schedule.notification === "always"))
      .run();
  }
  return getDiarySchedule(db, now);
}

export async function collectDiaryNotices(db: DB) {
  const { results } = await db
    .prepare(
      `UPDATE mascot_diary_drafts SET notify = 0 WHERE notify = 1
     RETURNING 'mascot-diary' AS taskId, 'succeeded' AS status,
       COALESCE((SELECT json_extract(value, '$.name') FROM settings WHERE key = 'mascot_diary_schedule'), '多云日记') AS name,
       CASE WHEN ${visibleDiaryDraft} THEN substr(content, 1, 80) ELSE '' END AS preview`,
    )
    .all<ScheduledChatNotice>();
  return results.filter((notice) => notice.preview);
}

export async function runScheduledTasks(
  db: DB,
  now: Date,
  runs: DurableObjectNamespace,
) {
  function stage(name: string, promise: Promise<unknown>) {
    return promise.catch((error) => {
      if (error && typeof error === "object") {
        try {
          Object.defineProperty(error, "scheduledStage", {
            value: name,
            configurable: true,
          });
        } catch {
          // Non-extensible failure values use the wrapper below.
        }
        if ("scheduledStage" in error) throw error;
      }
      const wrapped = new Error(
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
      Object.defineProperty(wrapped, "scheduledStage", { value: name });
      throw wrapped;
    });
  }
  await Promise.all([
    stage("reminders", sendScheduledReminders(db, now)),
    stage("diary", runDiaryTask(db, now, "scheduled")),
    stage("scheduled_chats", runDueChats(db, now, runs)),
  ]);
}
