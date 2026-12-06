import {
  DIARY_NOTE_LIMIT,
  type DiaryCard,
  type DiaryCardPage,
  type DiaryNote,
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
    .first<DiaryNote>();
  return { note: note ?? { content: "", version: 0 } };
}

async function readPersonalDiaryCards(
  db: DB,
  first: string,
  last: string,
  limit: number,
) {
  const { results } = await db
    .prepare(
      `SELECT note_key AS date, substr(trim(content, char(9, 10, 13, 32)), 1, 360) AS preview
       FROM personal_diary_entries
       WHERE note_key BETWEEN ? AND ? AND trim(content, char(9, 10, 13, 32)) <> ''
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

export async function saveDiaryNote(
  db: DB,
  kind: "mascot" | "personal",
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
  if (content.length > DIARY_NOTE_LIMIT)
    return bad(`内容最多 ${DIARY_NOTE_LIMIT} 字`);
  const table = kind === "personal" ? "personal_diary_entries" : "mascot_notes";
  const statement =
    version === 0
      ? db
          .prepare(
            `INSERT INTO ${table}(note_key, content) VALUES(?, ?) ON CONFLICT(note_key) DO NOTHING RETURNING content, version`,
          )
          .bind(date, content)
      : db
          .prepare(
            `UPDATE ${table} SET content = ?, version = version + 1 WHERE note_key = ? AND version = ? RETURNING content, version`,
          )
          .bind(content, date, version);
  const saved = await statement.first<DiaryNote>();
  if (!saved)
    throw new HttpError(
      409,
      "这段内容已在别处修改，请重新读取后再保存",
      "note_changed",
    );
  return saved;
}
