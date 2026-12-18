import {
  DIARY_NOTE_LIMIT,
  type DiaryCardPage,
  type DiaryDateCount,
  type DiaryNote,
  type PersonalDiaryCard,
  type PersonalDiaryNote,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mjs";
import { bad, HttpError, parseDate, text } from "./domain";

type DB = Pick<D1Database, "prepare">;

// SQLite trims only the characters listed here. Match JavaScript String.prototype.trim().
export const trimmedDiaryContent = `trim(content, char(
  0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007,
  0x2008, 0x2009, 0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF
))`;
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

export async function loadPersonalDiary(db: DB, id: number) {
  const note = await db
    .prepare(
      "SELECT id, date, content, version FROM personal_diary_entries WHERE id = ?",
    )
    .bind(id)
    .first<PersonalDiaryNote>();
  if (!note) throw new HttpError(404, "日记不存在", "not_found");
  return { note };
}

function readDiaryCursor(before: string | null, now: Date) {
  if (before === null) return { date: null, id: null };
  const match = /^(\d{4}-\d{2}-\d{2}):(\d+)$/.exec(before);
  if (!match) return bad("日记分页位置无效");
  const id = Number(match[2]);
  if (!Number.isSafeInteger(id) || id < 1) return bad("日记分页位置无效");
  return { date: diaryDate(match[1], now), id };
}

export async function listPersonalDiaryDates(db: DB, now: Date) {
  const { results } = await db
    .prepare(
      `SELECT date, COUNT(*) AS count FROM personal_diary_entries
     WHERE date <= ? AND ${trimmedDiaryContent} <> ''
     GROUP BY date ORDER BY date DESC`,
    )
    .bind(beijingDate(now))
    .all<DiaryDateCount>();
  return results;
}

export async function listPersonalDiaryPage(
  db: DB,
  params: URLSearchParams,
  now: Date,
): Promise<DiaryCardPage> {
  const pageSize = 30;
  const month = params.get("month");
  const date = params.get("date");
  const keyword = params.get("q")?.trim() ?? "";
  let first = "0001-01-01";
  let last = beijingDate(now);
  if (date !== null) {
    if (month !== null) bad("日期和月份不能同时筛选");
    first = last = diaryDate(date, now);
  } else if (month !== null) {
    [first, last] = diaryMonthRange(month, now);
  }
  const cursor = readDiaryCursor(params.get("before"), now);
  const { results } = await db
    .prepare(
      `SELECT id, date, substr(${trimmedDiaryContent}, 1, 360) AS preview
       FROM personal_diary_entries
       WHERE date BETWEEN ? AND ? AND ${trimmedDiaryContent} <> ''
       AND (? = '' OR instr(lower(content), lower(?)) > 0)
       AND (? IS NULL OR (date, id) < (?, ?))
       ORDER BY date DESC, id DESC LIMIT ?`,
    )
    .bind(
      first,
      last,
      keyword,
      keyword,
      cursor.id,
      cursor.date,
      cursor.id,
      pageSize + 1,
    )
    .all<PersonalDiaryCard>();
  const cards = results.slice(0, pageSize);
  const lastCard = cards.at(-1);
  return {
    cards,
    nextBefore:
      lastCard && results.length > pageSize
        ? `${lastCard.date}:${lastCard.id}`
        : null,
  };
}

function readDiaryContent(body: Record<string, unknown>) {
  const content = text(body.content);
  if (content.length > DIARY_NOTE_LIMIT)
    return bad(`内容最多 ${DIARY_NOTE_LIMIT} 字`);
  return content;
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

export async function createPersonalDiary(
  db: DB,
  date: string,
  body: Record<string, unknown>,
) {
  const content = readDiaryContent(body);
  if (!content.trim()) return bad("请先填写日记正文");
  const requestId = text(body.requestId);
  if (!/^[0-9a-f]{32}$/.test(requestId)) return bad("日记提交编号无效");
  const created = await db
    .prepare(
      `INSERT INTO personal_diary_entries(date, content, create_request_id) VALUES(?, ?, ?)
       ON CONFLICT(create_request_id) DO NOTHING RETURNING id, date, content, version`,
    )
    .bind(date, content, requestId)
    .first<PersonalDiaryNote>();
  if (created) return created;
  return db
    .prepare(
      "SELECT id, date, content, version FROM personal_diary_entries WHERE create_request_id = ?",
    )
    .bind(requestId)
    .first<PersonalDiaryNote>();
}

export async function savePersonalDiary(
  db: DB,
  id: number,
  date: string,
  body: Record<string, unknown>,
) {
  const content = readDiaryContent(body);
  const version = body.version;
  if (typeof version !== "string" || !/^[0-9a-f]{32}$/.test(version))
    return bad("缺少有效版本，请重新读取");
  const saved = await db
    .prepare(
      `UPDATE personal_diary_entries SET date = ?, content = ?, version = ${newPersonalVersion}
       WHERE id = ? AND version = ? RETURNING id, date, content, version`,
    )
    .bind(date, content, id, version)
    .first<PersonalDiaryNote>();
  if (!saved) diaryChanged();
  return saved;
}
