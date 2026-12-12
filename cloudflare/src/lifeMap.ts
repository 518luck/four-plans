import {
  LIFE_MAP_SCENES,
  TASK_TITLE_LIMIT,
  type LifeMap,
  type LifeMapFlag,
  type LifeMapScene,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mjs";
import { input } from "./auth";
import { trimmedDiaryContent } from "./diaryNotes";
import { bad, HttpError, integer, parseDate, text } from "./domain";

type DB = Pick<D1Database, "prepare">;

const selectFlags = `
  SELECT f.id, f.title, f.x, f.y, f.completed_on AS completedOn, f.version,
         t.id AS taskId, t.title AS taskTitle, d.id AS diaryId, d.date AS diaryDate
  FROM life_map_flags f
  LEFT JOIN tasks t ON t.id = f.task_id
  LEFT JOIN personal_diary_entries d ON d.id = f.diary_id AND ${trimmedDiaryContent} <> ''`;

export async function loadLifeMap(db: DB): Promise<LifeMap> {
  const scene = await db
    .prepare("SELECT value FROM settings WHERE key='life_map_scene'")
    .first<LifeMapScene>("value");
  const flags = await db
    .prepare(selectFlags + " ORDER BY f.id")
    .all<LifeMapFlag>();
  return { scene: scene ?? "jade", flags: flags.results };
}

export async function saveLifeMapScene(db: DB, value: unknown, stamp: string) {
  const scene = LIFE_MAP_SCENES.find((item) => item === value);
  if (!scene) return bad("请选择地图背景");
  await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at) VALUES('life_map_scene', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    )
    .bind(scene, stamp)
    .run();
  return { scene };
}

function coordinate(value: unknown) {
  if (typeof value !== "number" || !(value >= 0 && value <= 1))
    return bad("请在地图内选择位置");
  return value;
}

function flagChanged(): never {
  throw new HttpError(409, "这面小旗已在别处更新，请重新读取", "conflict");
}

const flagFields = ["title", "x", "y", "completedOn", "taskId", "diaryId"];

export async function saveLifeMapFlag(
  db: DB,
  request: Request,
  now: Date,
  id?: number,
) {
  const body = await input(
    request,
    id ? [...flagFields, "version"] : flagFields,
  );
  const previous = id
    ? await db
        .prepare(selectFlags + " WHERE f.id=?")
        .bind(id)
        .first<LifeMapFlag>()
    : null;
  if (id && !previous)
    throw new HttpError(404, "这面小旗已被移除", "not_found");
  if (previous && previous.version !== integer(body.version)) flagChanged();

  const title = text(body.title, previous?.title ?? "").trim();
  if (!title || [...title].length > TASK_TITLE_LIMIT)
    bad(`目标需要 1–${TASK_TITLE_LIMIT} 个字`);
  const x = coordinate(body.x === undefined ? previous?.x : body.x);
  const y = coordinate(body.y === undefined ? previous?.y : body.y);
  const taskId =
    body.taskId === undefined ? (previous?.taskId ?? null) : body.taskId;
  let completedOn = previous?.completedOn ?? null;
  if (taskId !== null) {
    if (body.completedOn !== undefined) bad("请在看板上勾选关联计划");
    const task = await db
      .prepare(
        `SELECT CASE WHEN done THEN date(completed_at, '+8 hours') END AS completedOn
         FROM tasks WHERE user_id=1 AND id=? AND deleted_at IS NULL`,
      )
      .bind(text(taskId))
      .first<{ completedOn: string | null }>();
    if (!task) return bad("关联计划不存在，请重新选择");
    completedOn = task.completedOn;
  } else if (body.completedOn !== undefined) {
    completedOn = body.completedOn === null ? null : text(body.completedOn);
    if (completedOn !== null) {
      parseDate(completedOn);
      if (completedOn > beijingDate(now)) bad("达成日期不能晚于今天");
    }
  }

  const diaryId =
    body.diaryId === undefined ? (previous?.diaryId ?? null) : body.diaryId;
  if (diaryId !== null && diaryId !== previous?.diaryId) {
    if (!completedOn) bad("达成目标后才能引用日记");
    if (
      typeof diaryId !== "number" ||
      !Number.isSafeInteger(diaryId) ||
      diaryId < 1
    )
      return bad("请选择有效的日记");
    const entry = await db
      .prepare(
        `SELECT id FROM personal_diary_entries WHERE id=? AND ${trimmedDiaryContent} <> ''`,
      )
      .bind(diaryId)
      .first();
    if (!entry) bad("这篇日记不存在或已清空，请重新选择");
  }

  const values = [title, x, y, completedOn, taskId, diaryId];
  const saved = await (
    previous
      ? db
          .prepare(
            `UPDATE life_map_flags SET title=?, x=?, y=?, completed_on=?, task_id=?,
         diary_id=?, version=version+1 WHERE id=? AND version=? RETURNING id`,
          )
          .bind(...values, previous.id, previous.version)
      : db
          .prepare(
            `INSERT INTO life_map_flags(title, x, y, completed_on, task_id, diary_id)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
          )
          .bind(...values)
  ).first<number>("id");
  if (!saved) flagChanged();
  return db
    .prepare(selectFlags + " WHERE f.id=?")
    .bind(saved)
    .first<LifeMapFlag>();
}

export async function deleteLifeMapFlag(db: DB, id: number, version: number) {
  const result = await db
    .prepare("DELETE FROM life_map_flags WHERE id=? AND version=?")
    .bind(id, version)
    .run();
  if (!result.meta.changes) flagChanged();
}
