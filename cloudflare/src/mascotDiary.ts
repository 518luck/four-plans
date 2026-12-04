import {
  MASCOT_DIARY_LIMIT,
  type MascotDiaryCard,
  type MascotDiaryDay,
  type MascotNote,
} from "../../shared/contracts";
import {
  addDays,
  bad,
  beijingDate,
  HttpError,
  parseDate,
  text,
} from "./domain";

type DB = Pick<D1Database, "prepare">;
const diaryContextLimit = 4_000;

export function diaryDate(value: string | null, now: Date) {
  const today = beijingDate(now);
  const date = value ?? today;
  parseDate(date);
  if (date > today) bad("请选择今天或更早的日期");
  return date;
}

export async function loadDiaryContext(db: DB, now: Date) {
  const { results } = await db
    .prepare(
      `SELECT note_key AS date, substr(content, 1, ?1) AS content
       FROM mascot_notes
       WHERE note_key <= ?2 AND trim(content, char(9, 10, 13, 32)) <> ''
       ORDER BY note_key DESC LIMIT 30`,
    )
    .bind(diaryContextLimit, beijingDate(now))
    .all<{ date: string; content: string }>();
  return results
    .map(({ date, content }) => `${date}\n${content.trim()}`)
    .join("\n\n")
    .slice(0, diaryContextLimit);
}

async function loadDiaryDays(db: DB, first: string, last: string) {
  const start = new Date(`${first}T00:00:00+08:00`).toISOString();
  const end = new Date(`${addDays(last, 1)}T00:00:00+08:00`).toISOString();
  const [notes, events] = await Promise.all([
    db
      .prepare(
        "SELECT note_key AS date, content, version FROM mascot_notes WHERE note_key BETWEEN ? AND ?",
      )
      .bind(first, last)
      .all<MascotNote & { date: string }>(),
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
  for (const { date, content, version } of notes.results)
    days.set(date, { note: { content, version }, activities: [] });
  for (const { day, kind, title } of events.results) {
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
        .slice(0, MASCOT_DIARY_LIMIT);
  }
  return days;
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
): Promise<MascotDiaryCard[]> {
  const first = diaryDate(`${month}-01`, now);
  const last = parseDate(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const through = beijingDate(now);
  const end = last.toISOString().slice(0, 10);
  const days = await loadDiaryDays(db, first, end < through ? end : through);
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .flatMap(([date, { note }]) => {
      const content = note.content.trim();
      return content ? [{ date, preview: content.slice(0, 360) }] : [];
    });
}

export async function saveMascotDiary(
  db: DB,
  date: string,
  body: Record<string, unknown>,
) {
  const content = text(body.content);
  const version = body.version;
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 0
  )
    return bad("缺少有效版本，请重新读取");
  if (content.length > MASCOT_DIARY_LIMIT)
    return bad(`内容最多 ${MASCOT_DIARY_LIMIT} 字`);
  const statement =
    version === 0
      ? db
          .prepare(
            "INSERT INTO mascot_notes(note_key, content) VALUES(?, ?) ON CONFLICT(note_key) DO NOTHING RETURNING content, version",
          )
          .bind(date, content)
      : db
          .prepare(
            "UPDATE mascot_notes SET content = ?, version = version + 1 WHERE note_key = ? AND version = ? RETURNING content, version",
          )
          .bind(content, date, version);
  const saved = await statement.first<MascotNote>();
  if (!saved)
    throw new HttpError(
      409,
      "这段内容已在别处修改，请重新读取后再保存",
      "note_changed",
    );
  return saved;
}
