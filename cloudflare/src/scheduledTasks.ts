import type {
  MascotDiaryEntry,
  MascotDiarySchedule,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mjs";
import { trimmedDiaryContent } from "./diaryNotes";
import { bad, boolean, text } from "./domain";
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
  body: Record<string, unknown>,
) {
  const enabled = boolean(body.enabled);
  const time = text(body.time);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    return bad("请选择有效的执行时间");
  await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at) VALUES ('mascot_diary_schedule', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(JSON.stringify({ enabled, time }), now.toISOString())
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
  if (
    trigger === "scheduled" &&
    (!schedule.enabled ||
      now.getTime() < Date.parse(`${schedule.date}T${schedule.time}:00+08:00`))
  )
    return schedule;
  await writeMascotDiary(db, schedule.date);
  return getDiarySchedule(db, now);
}

export async function runScheduledTasks(db: DB, now: Date) {
  await Promise.all([
    sendScheduledReminders(db, now),
    runDiaryTask(db, now, "scheduled"),
    runDueChats(db, now),
  ]);
}
