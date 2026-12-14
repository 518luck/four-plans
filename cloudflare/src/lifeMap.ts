import {
  TASK_TITLE_LIMIT,
  placeKinds,
  festivalEffects,
  festivalScenes,
  type LifeMapFestival,
  type LifeMapPlace,
  type LifeMap,
  type LifeMapFlag,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mjs";
import { input } from "./auth";
import { trimmedDiaryContent } from "./diaryNotes";
import { bad, boolean, HttpError, integer, parseDate, text } from "./domain";

type DB = Pick<D1Database, "prepare">;

const selectFlags = `
  SELECT f.id, f.title, f.target_on AS targetOn, f.y, f.completed_on AS completedOn, f.version,
         t.id AS taskId, t.title AS taskTitle, d.id AS diaryId, d.date AS diaryDate
  FROM life_map_flags f
  LEFT JOIN tasks t ON t.id = f.task_id
  LEFT JOIN personal_diary_entries d ON d.id = f.diary_id AND ${trimmedDiaryContent} <> ''`;

export async function loadLifeMap(db: DB): Promise<LifeMap> {
  const flags = await db
    .prepare(selectFlags + " ORDER BY f.target_on, f.id")
    .all<LifeMapFlag>();
  const places = await db
    .prepare(
      `SELECT ${placeColumns} FROM life_map_places ORDER BY start_on DESC, id DESC`,
    )
    .all<LifeMapPlace>();
  const festivals = await db
    .prepare(`SELECT * FROM life_map_festivals ORDER BY date, id`)
    .all<FestivalRow>();
  return {
    flags: flags.results,
    places: places.results,
    festivals: festivals.results.map(toFestival),
  };
}

function coordinate(value: unknown) {
  if (typeof value !== "number" || !(value >= 0 && value <= 1))
    return bad("请在地图内选择位置");
  return value;
}

function flagChanged(): never {
  throw new HttpError(409, "这面小旗已在别处更新，请重新读取", "conflict");
}

const flagFields = [
  "title",
  "targetOn",
  "y",
  "completedOn",
  "taskId",
  "diaryId",
];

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
  const targetOn = text(body.targetOn, previous?.targetOn);
  parseDate(targetOn);
  if (targetOn !== previous?.targetOn && targetOn < beijingDate(now))
    bad("只能在今天或未来插旗");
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

  const values = [title, targetOn, y, completedOn, taskId, diaryId];
  const saved = await (
    previous
      ? db
          .prepare(
            `UPDATE life_map_flags SET title=?, target_on=?, y=?, completed_on=?, task_id=?,
         diary_id=?, version=version+1 WHERE id=? AND version=? RETURNING id`,
          )
          .bind(...values, previous.id, previous.version)
      : db
          .prepare(
            `INSERT INTO life_map_flags(title, target_on, y, completed_on, task_id, diary_id)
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

const placeColumns =
  "id, name, kind, start_on AS startOn, end_on AS endOn, address, memory, version";
function placeChanged(): never {
  throw new HttpError(409, "地点已被修改或删除，请重新读取", "conflict");
}

export async function savePlace(db: DB, request: Request, id?: number) {
  const fields = ["name", "kind", "startOn", "endOn", "address", "memory"];
  const body = await input(request, id ? [...fields, "version"] : fields);
  const name = text(body.name).trim();
  const kind = placeKinds.find((k) => k === body.kind);
  const start = text(body.startOn);
  const end = body.endOn === null ? null : text(body.endOn);
  const address = text(body.address, "").trim();
  const memory = text(body.memory, "").trim();
  if (!name || name.length > 80 || !kind)
    return bad("请填写地点名称（最多 80 字）和类型");
  if (address.length > 200 || memory.length > 2000)
    bad("详细地址最多 200 字，回忆最多 2000 字");
  parseDate(start);
  if (end !== null) {
    parseDate(end);
    if (end < start) bad("结束日期不能早于开始日期");
  }
  const values = [name, kind, start, end, address, memory];
  const saved = await (
    id
      ? db
          .prepare(
            `UPDATE life_map_places SET name=?,kind=?,start_on=?,end_on=?,address=?,memory=?,version=version+1 WHERE id=? AND version=? RETURNING ${placeColumns}`,
          )
          .bind(...values, id, integer(body.version))
      : db
          .prepare(
            `INSERT INTO life_map_places(name,kind,start_on,end_on,address,memory) VALUES(?,?,?,?,?,?) RETURNING ${placeColumns}`,
          )
          .bind(...values)
  ).first<LifeMapPlace>();
  return saved ?? placeChanged();
}

export async function deletePlace(db: DB, id: number, version: number) {
  const deleted = await db
    .prepare(
      "DELETE FROM life_map_places WHERE id=? AND version=? RETURNING id",
    )
    .bind(id, version)
    .first();
  if (!deleted) placeChanged();
}

type FestivalRow = Omit<LifeMapFestival, "yearly"> & { yearly: number };
function toFestival(row: FestivalRow): LifeMapFestival {
  return { ...row, yearly: !!row.yearly };
}

function festivalChanged(): never {
  throw new HttpError(409, "节日已被修改或删除，请重新读取", "conflict");
}

export async function saveFestival(db: DB, request: Request, id?: number) {
  const fields = ["name", "date", "yearly", "scene", "effect"];
  const body = await input(request, id ? [...fields, "version"] : fields);
  const name = text(body.name).trim();
  const date = text(body.date);
  if (!name || name.length > 32) bad("节日名称需要 1–32 个字");
  parseDate(date);
  const yearly = boolean(body.yearly);
  const scene =
    body.scene === null ? null : festivalScenes.find((id) => id === body.scene);
  const effect =
    body.effect === null
      ? null
      : festivalEffects.find((id) => id === body.effect);
  if (scene === undefined || effect === undefined)
    return bad("请选择有效的节日素材");
  const values = [name, date, Number(yearly), scene, effect];
  const row = await (
    id
      ? db
          .prepare(
            "UPDATE life_map_festivals SET name=?,date=?,yearly=?,scene=?,effect=?,version=version+1 WHERE id=? AND version=? RETURNING *",
          )
          .bind(...values, id, integer(body.version))
      : db
          .prepare(
            "INSERT INTO life_map_festivals(name,date,yearly,scene,effect) VALUES(?,?,?,?,?) RETURNING *",
          )
          .bind(...values)
  ).first<FestivalRow>();
  return row ? toFestival(row) : festivalChanged();
}

export async function deleteFestival(db: DB, id: number, version: number) {
  const result = await db
    .prepare("DELETE FROM life_map_festivals WHERE id=? AND version=?")
    .bind(id, version)
    .run();
  if (!result.meta.changes) festivalChanged();
}
