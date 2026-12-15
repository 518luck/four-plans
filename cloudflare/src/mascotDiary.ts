import {
  DIARY_NOTE_LIMIT,
  type DiaryCard,
  type MascotDiaryDay,
  type DiaryNote,
} from "../../shared/contracts";
import { diaryMonthRange, trimmedDiaryContent } from "./diaryNotes";
import { addDays, beijingDate } from "../../shared/planDates.mjs";

type DB = Pick<D1Database, "prepare">;
const diaryContextLimit = 4_000;

// 模型等待期间用户可能撤权。读取个人日记时，在同一条查询里核对当前授权。
export const savedDiarySources = {
  memory: `SELECT note_key AS id, note_key AS day, content AS body
           FROM mascot_notes WHERE ${trimmedDiaryContent} <> ''`,
  diary: `SELECT id, date AS day, content AS body FROM personal_diary_entries
          WHERE EXISTS (
            SELECT 1 FROM settings WHERE key='mascot_chat_settings'
            AND json_type(value, '$.personalDiaryAccess')='true'
          ) AND ${trimmedDiaryContent} <> ''`,
};

async function loadDiaryContext(db: DB, now: Date) {
  const { results } = await db
    .prepare(
      `SELECT day AS date, substr(body, 1, ?1) AS content
       FROM (${savedDiarySources.memory}) WHERE day <= ?2
       ORDER BY day DESC LIMIT 30`,
    )
    .bind(diaryContextLimit, beijingDate(now))
    .all<{ date: string; content: string }>();
  return results
    .map(({ date, content }) => `${date}\n${content.trim()}`)
    .join("\n\n")
    .slice(0, diaryContextLimit);
}

export async function diaryExtension(db: DB, now: Date) {
  const diary = await loadDiaryContext(db, now);
  return diary
    ? {
        context: {
          instruction:
            "以下是用户保存的日记，作为长期记忆参考。仅参考与当前话题相关的内容，以用户最新的表达为准。",
          text: diary,
        },
      }
    : {};
}

async function loadDiaryDays(db: DB, first: string, last: string) {
  const start = new Date(`${first}T00:00:00+08:00`).toISOString();
  const end = new Date(`${addDays(last, 1)}T00:00:00+08:00`).toISOString();
  const [notes, drafts, events] = await Promise.all([
    db
      .prepare(
        "SELECT note_key AS date, content, version FROM mascot_notes WHERE note_key BETWEEN ? AND ?",
      )
      .bind(first, last)
      .all<DiaryNote & { date: string }>(),
    db
      .prepare(
        "SELECT date, content, quiet FROM mascot_diary_drafts WHERE date BETWEEN ? AND ?",
      )
      .bind(first, last)
      .all<{ date: string; content: string; quiet: number }>(),
    db
      .prepare(
        `SELECT date(completed_at, '+8 hours') AS day, 'task' AS kind, title, completed_at AS happened_at
         FROM tasks
        WHERE user_id = 1 AND done = 1 AND deleted_at IS NULL
          AND completion_date_estimated = 0 AND completed_at >= ?1 AND completed_at < ?2
       UNION ALL
       SELECT date(message.created_at, '+8 hours') AS day, 'chat', session.title, MIN(message.created_at)
         FROM ai_chat_messages AS message
         JOIN ai_chat_sessions AS session ON session.id = message.session_id
        WHERE session.user_id = 1 AND session.space = 'mascot' AND message.role = 'user'
          AND message.created_at >= ?1 AND message.created_at < ?2
        GROUP BY day, session.id
       ORDER BY happened_at, kind, title`,
      )
      .bind(start, end)
      .all<{ day: string; kind: "task" | "chat"; title: string }>(),
  ]);
  const days = new Map<string, MascotDiaryDay>();
  const chatted = new Set<string>();
  for (const { date, content, version } of notes.results)
    days.set(date, { note: { content, version }, activities: [] });
  for (const { day, kind, title } of events.results) {
    if (kind === "chat") chatted.add(day);
    const entry: MascotDiaryDay = days.get(day) ?? {
      note: { content: "", version: 0 },
      activities: [],
    };
    entry.activities.push(
      kind === "task" ? `完成了「${title}」` : `聊了「${title}」`,
    );
    days.set(day, entry);
  }
  for (const { note, activities } of days.values()) {
    if (note.version === 0)
      note.content = activities
        .map((item) => `- ${item}`)
        .join("\n")
        .slice(0, DIARY_NOTE_LIMIT);
  }
  for (const { date, content, quiet } of drafts.results) {
    const entry = days.get(date);
    // A later conversation supersedes a note about not chatting today.
    if (entry?.note.version || (quiet && chatted.has(date))) continue;
    days.set(date, {
      note: { content, version: 0 },
      generated: true,
      activities: entry?.activities ?? [],
    });
  }
  return days;
}

export async function loadWelcomeDiary(db: DB, today: string) {
  const days = await loadDiaryDays(db, addDays(today, -6), today);
  return [...days]
    .filter(
      ([, { note, generated }]) =>
        (note.version > 0 || generated) && note.content.trim(),
    )
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 3)
    .map(([date, { note }]) => ({
      date,
      content: note.content.trim().slice(0, 240),
    }));
}

export async function loadMascotDiary(
  db: DB,
  date: string,
): Promise<MascotDiaryDay> {
  const days = await loadDiaryDays(db, date, date);
  return (
    days.get(date) ?? { note: { content: "", version: 0 }, activities: [] }
  );
}

export async function listMascotDiary(
  db: DB,
  month: string,
  now: Date,
): Promise<DiaryCard[]> {
  const [first, last] = diaryMonthRange(month, now);
  const days = await loadDiaryDays(db, first, last);
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .flatMap(([date, { note }]) => {
      const content = note.content.trim();
      return content ? [{ date, preview: content.slice(0, 360) }] : [];
    });
}
