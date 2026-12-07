import {
  DIARY_NOTE_LIMIT,
  type DiaryCard,
  type DiaryCardPage,
  type DiaryNote,
  type PersonalDiaryNote,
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

const trimmedDiaryContent = "trim(content, char(9, 10, 13, 32))";
const occupiedPersonalDate = `SELECT 1 FROM personal_diary_entries
  WHERE note_key = ? AND ${trimmedDiaryContent} <> ''`;
const newPersonalVersion = "lower(hex(randomblob(16)))";

export function diaryDate(value: string | null, now: Date) {
  const today = beijingDate(now);
  const date = value ?? today;
  parseDate(date);
  if (date > today) bad("请选择今天或更早的日期");
  return date;
}

export function diaryMonthRange(month: string, now: Date) {
  const first = diaryDate(`${month}-01`, now);
  const last = parseDate(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const through = beijingDate(now);
  const end = last.toISOString().slice(0, 10);
  return [first, end < through ? end : through] as const;
}

export async function loadPersonalDiary(db: DB, date: string) {
  const note = await db
    .prepare(
      "SELECT content, version FROM personal_diary_entries WHERE note_key = ?",
    )
    .bind(date)
    .first<PersonalDiaryNote>();
  return { note: note ?? { content: "", version: null } };
}

async function readPersonalDiaryCards(
  db: DB,
  first: string,
  last: string,
  limit: number,
) {
  const { results } = await db
    .prepare(
      `SELECT note_key AS date, substr(${trimmedDiaryContent}, 1, 360) AS preview
       FROM personal_diary_entries
       WHERE note_key BETWEEN ? AND ? AND ${trimmedDiaryContent} <> ''
       ORDER BY note_key DESC LIMIT ?`,
    )
    .bind(first, last, limit)
    .all<DiaryCard>();
  return results;
}

export async function listPersonalDiary(db: DB, month: string, now: Date) {
  const [first, last] = diaryMonthRange(month, now);
  return readPersonalDiaryCards(db, first, last, 31);
}

export async function listPersonalDiaryPage(
  db: DB,
  before: string | null,
  now: Date,
): Promise<DiaryCardPage> {
  const pageSize = 30;
  const last =
    before === null ? beijingDate(now) : addDays(diaryDate(before, now), -1);
  const rows = await readPersonalDiaryCards(
    db,
    "0001-01-01",
    last,
    pageSize + 1,
  );
  const cards = rows.slice(0, pageSize);
  return {
    cards,
    nextBefore: rows.length > pageSize ? cards.at(-1)!.date : null,
  };
}

function readDiaryContent(body: Record<string, unknown>) {
  const content = text(body.content);
  if (content.length > DIARY_NOTE_LIMIT)
    return bad(`内容最多 ${DIARY_NOTE_LIMIT} 字`);
  return content;
}

function readPersonalDiaryDraft(body: Record<string, unknown>) {
  const content = readDiaryContent(body);
  const version = body.version;
  if (
    version !== null &&
    (typeof version !== "string" || !/^[0-9a-f]{32}$/.test(version))
  )
    return bad("缺少有效版本，请重新读取");
  return { content, version };
}

function diaryChanged(): never {
  throw new HttpError(
    409,
    "这段内容已在别处修改，请重新读取后再保存",
    "note_changed",
  );
}

export async function saveMascotDiaryNote(
  db: DB,
  date: string,
  body: Record<string, unknown>,
) {
  const content = readDiaryContent(body);
  const version = body.version;
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 0
  )
    return bad("缺少有效版本，请重新读取");
  const statement =
    version === 0
      ? db
          .prepare(
            `INSERT INTO mascot_notes(note_key, content) VALUES(?, ?) ON CONFLICT(note_key) DO NOTHING RETURNING content, version`,
          )
          .bind(date, content)
      : db
          .prepare(
            `UPDATE mascot_notes SET content = ?, version = version + 1 WHERE note_key = ? AND version = ? RETURNING content, version`,
          )
          .bind(content, date, version);
  const saved = await statement.first<DiaryNote>();
  if (!saved) diaryChanged();
  return saved;
}

export async function savePersonalDiary(
  db: DB,
  date: string,
  body: Record<string, unknown>,
) {
  const { content, version } = readPersonalDiaryDraft(body);
  const statement =
    version === null
      ? db
          .prepare(
            `INSERT INTO personal_diary_entries(note_key, content) VALUES(?, ?)
       ON CONFLICT(note_key) DO NOTHING RETURNING content, version`,
          )
          .bind(date, content)
      : db
          .prepare(
            `UPDATE personal_diary_entries SET content = ?, version = ${newPersonalVersion}
       WHERE note_key = ? AND version = ? RETURNING content, version`,
          )
          .bind(content, date, version);
  const saved = await statement.first<PersonalDiaryNote>();
  if (!saved) diaryChanged();
  return saved;
}

export async function movePersonalDiary(
  db: DB,
  date: string,
  targetDate: string,
  body: Record<string, unknown>,
) {
  const { content, version } = readPersonalDiaryDraft(body);
  if (date === targetDate) bad("请选择不同的日期");
  if (!content.trim()) bad("请先填写日记正文");

  const statement =
    version === null
      ? db
          .prepare(
            `INSERT OR REPLACE INTO personal_diary_entries(note_key, content)
             SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM personal_diary_entries WHERE note_key = ?)
             AND NOT EXISTS (${occupiedPersonalDate})
             RETURNING content, version`,
          )
          .bind(targetDate, content, date, targetDate)
      : db
          .prepare(
            `UPDATE OR REPLACE personal_diary_entries SET note_key = ?, content = ?, version = ${newPersonalVersion}
             WHERE note_key = ? AND version = ?
             AND NOT EXISTS (${occupiedPersonalDate})
             RETURNING content, version`,
          )
          .bind(targetDate, content, date, version, targetDate);
  const saved = await statement.first<PersonalDiaryNote>();
  if (!saved) {
    const occupied = await db
      .prepare(occupiedPersonalDate)
      .bind(targetDate)
      .first();
    if (occupied)
      throw new HttpError(
        409,
        "目标日期已有日记，请选择其他日期",
        "diary_date_taken",
      );
    diaryChanged();
  }
  return saved;
}
