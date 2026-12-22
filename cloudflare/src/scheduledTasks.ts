import type {
  MascotDiaryEntry,
  MascotDiarySchedule,
  MascotDiarySettings,
  ScheduledChatNotice,
} from "../../shared/contracts";
import { diaryNextRun, nextChatRun } from "../../shared/chatSchedule.mjs";
import { beijingDate } from "../../shared/planDates.mjs";
import { trimmedDiaryContent } from "./diaryNotes";
import { bad } from "./domain";
import { writeMascotDiary } from "./mascotDiaryWriter";
import { sendScheduledReminders } from "./reminders";
import { runDueChats } from "./scheduledChats";

type DB = Pick<D1Database, "prepare" | "batch">;

export async function recentDiaryEntries(db: DB, now: Date) {
  // Saving a note removes its draft. Activity previews are not task output.
  const { results } = await db
    .prepare(
      `SELECT date, content, source FROM mascot_diary_drafts WHERE date <= ?1
       UNION ALL
       SELECT note_key AS date, content, 'saved' FROM mascot_notes
       WHERE note_key <= ?1 AND ${trimmedDiaryContent} <> ''
       ORDER BY date DESC LIMIT 10`,
    )
    .bind(beijingDate(now))
    .all<MascotDiaryEntry>();
  return results;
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
        ELSE COALESCE((SELECT source FROM mascot_diary_drafts WHERE date = ?1), 'idle')
        END AS state`,
    )
    .bind(date)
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
      return bad("今天已经有日记记录，请选择其他日期");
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
  if (schedule.state !== "idle") return schedule;
  if (trigger === "scheduled") {
    const next = diaryNextRun(schedule);
    if (!next || Date.parse(next) > now.getTime()) return schedule;
  }
  const written = await writeMascotDiary(db, schedule);
  if (
    written &&
    trigger === "scheduled" &&
    schedule.notification &&
    schedule.notification !== "off"
  ) {
    await db
      .prepare(
        `UPDATE mascot_diary_drafts SET notify = 1 WHERE date = ?1
       AND (?2 OR source = 'fallback' OR content IS NOT (
         SELECT content FROM mascot_diary_drafts WHERE date < ?1 ORDER BY date DESC LIMIT 1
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
       substr(content, 1, 80) AS preview`,
    )
    .all<ScheduledChatNotice>();
  return results;
}

export async function runScheduledTasks(
  db: DB,
  now: Date,
  runs: DurableObjectNamespace,
) {
  await Promise.all([
    sendScheduledReminders(db, now),
    runDiaryTask(db, now, "scheduled"),
    runDueChats(db, now, runs),
  ]);
}
