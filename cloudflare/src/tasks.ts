import {
  DEFAULT_TASK_IMPORTANCE,
  PLAN_BUCKETS,
  type Task,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mjs";
import { input, randomToken } from "./auth";
import {
  HttpError,
  conflict,
  bad,
  text,
  integer,
  boolean,
  parseDate,
  taskFromRow,
  taskImportance,
  reminderAdvance,
  validateTask,
  taskPlacement,
  type Row,
} from "./domain";
import { taskTagIds } from "./taskTags";

type DB = Pick<D1Database, "prepare">;

const taskFields = [
  "title",
  "notes",
  "tagIds",
  "bucket",
  "date",
  "importance",
  "reminderDate",
  "reminderTime",
  "reminderAdvance",
];

export const taskOrder = "done, importance DESC, created_at, id";
const resetReminder = "reminded_at='', reminder_claimed_at=NULL,";

export async function readTasks(db: DB): Promise<Task[]> {
  return (
    await db
      .prepare(
        `SELECT * FROM tasks WHERE user_id=1 ORDER BY deleted_at DESC, ${taskOrder}`,
      )
      .all<Row>()
  ).results.map(taskFromRow);
}

async function findTask(db: DB, id: string): Promise<Task> {
  const row = await db
    .prepare("SELECT * FROM tasks WHERE id=? AND user_id=1")
    .bind(id)
    .first<Row>();
  if (!row) throw new HttpError(404, "这项计划已被移除", "not_found");
  return taskFromRow(row);
}

async function findTrashTask(db: DB, id: string, date: string): Promise<Task> {
  const task = await findTask(db, id);
  if (taskPlacement(task, date) !== "trash") conflict();
  return task;
}

export async function restoreTrashTask(
  db: DB,
  id: string,
  request: Request,
  now: Date,
) {
  const body = await input(request, ["version", "bucket"]);
  const version = integer(body.version);
  const today = beijingDate(now);
  const task = await findTrashTask(db, id, today);
  if (task.recurringId && body.bucket !== undefined)
    bad("持久计划的打卡任务只能恢复到原持久计划");
  const bucket = task.recurringId ? task.bucket : text(body.bucket, "");
  if (!Object.hasOwn(PLAN_BUCKETS, bucket)) bad("请选择有效的计划格");
  const date = task.recurringId ? task.date : today;
  const previousReminderDate = task.reminderDate ?? "";
  const reminderDate =
    date !== task.date && task.reminderTime ? date : previousReminderDate;
  const result = await db
    .prepare(
      `UPDATE tasks SET bucket=?,scheduled_date=?,deadline=NULL,deleted_at=NULL,
       reminder_date=?, ${reminderDate !== previousReminderDate ? resetReminder : ""}
       updated_at=?,version=version+1
       WHERE id=? AND user_id=1 AND version=? AND deleted_at IS ?`,
    )
    .bind(
      bucket,
      date,
      reminderDate,
      now.toISOString(),
      id,
      version,
      task.deletedAt ?? null,
    )
    .run();
  if (!result.meta.changes) conflict();
}

export async function createTask(
  db: DB,
  request: Request,
  stamp: string,
): Promise<Task> {
  const body = await input(request, taskFields);
  const task: Task = {
    id: randomToken(12),
    title: text(body.title),
    notes: text(body.notes, ""),
    tagIds: await taskTagIds(db, body.tagIds),
    bucket: text(body.bucket) as Task["bucket"],
    date: text(body.date),
    done: false,
    importance:
      body.importance === undefined
        ? DEFAULT_TASK_IMPORTANCE
        : taskImportance(body.importance),
    reminderDate:
      body.reminderDate === undefined ? undefined : text(body.reminderDate),
    reminderTime: text(body.reminderTime, "") || undefined,
    reminderAdvance: reminderAdvance(body.reminderAdvance),
    version: 1,
    createdAt: stamp,
    updatedAt: stamp,
  };
  validateTask(task);
  await db
    .prepare(
      "INSERT INTO tasks(id,user_id,title,notes,tag_ids,bucket,scheduled_date,importance,created_at,updated_at,reminder_time,reminder_advance,reminder_date) VALUES(?,1,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      task.id,
      task.title,
      task.notes,
      JSON.stringify(task.tagIds),
      task.bucket,
      task.date,
      task.importance,
      stamp,
      stamp,
      task.reminderTime || "",
      task.reminderAdvance || 0,
      task.reminderDate || "",
    )
    .run();
  return task;
}

export async function updateTask(
  db: DB,
  id: string,
  request: Request,
  now: Date,
  fromTrash = false,
): Promise<Task> {
  const stamp = now.toISOString();
  const body = await input(request, [
    ...taskFields,
    "version",
    ...(fromTrash ? [] : ["done", "deadline"]),
  ]);
  const version = integer(body.version);
  const today = beijingDate(now);
  const original = fromTrash
    ? await findTrashTask(db, id, today)
    : await findTask(db, id);
  if (!fromTrash && original.deletedAt)
    throw new HttpError(404, "这项计划已被移除", "not_found");
  if (original.version !== version) conflict();
  const task = { ...original };
  if (body.title !== undefined) task.title = text(body.title);
  if (body.notes !== undefined) task.notes = text(body.notes);
  if (body.tagIds !== undefined)
    task.tagIds = await taskTagIds(db, body.tagIds);
  if (body.bucket !== undefined)
    task.bucket = text(body.bucket) as Task["bucket"];
  if (body.date !== undefined) task.date = text(body.date);
  else if (task.bucket !== "today" && task.bucket !== original.bucket)
    task.date = today;
  const moved = task.date !== original.date || task.bucket !== original.bucket;
  if (body.reminderDate !== undefined)
    task.reminderDate = text(body.reminderDate);
  else if (task.date !== original.date) task.reminderDate = task.date;
  if (body.done !== undefined) task.done = boolean(body.done);
  if (body.importance !== undefined)
    task.importance = taskImportance(body.importance);
  if (body.reminderTime !== undefined)
    task.reminderTime = text(body.reminderTime) || undefined;
  if (body.reminderAdvance !== undefined)
    task.reminderAdvance = reminderAdvance(body.reminderAdvance);
  validateTask(task);
  const reminderChanged =
    task.reminderTime !== original.reminderTime ||
    task.reminderDate !== original.reminderDate ||
    task.reminderAdvance !== original.reminderAdvance;
  if (reminderChanged) task.remindedAt = undefined;
  if (body.deadline !== undefined) {
    const deadline = text(body.deadline);
    parseDate(deadline);
    if (task.bucket === "today" || task.done)
      bad("只能修改未完成的三天、周或月计划的剩余天数");
    if (deadline < today || deadline < task.date)
      bad("截止日期不能早于今天或计划开始日期");
    task.deadline = deadline;
  } else if (moved) {
    task.deadline = undefined;
  }
  if (fromTrash && moved) {
    if (task.date < today) bad("请选择今天或之后的计划日期");
    task.deletedAt = undefined;
  }
  if (task.done !== original.done) {
    task.completedAt = task.done ? stamp : undefined;
    task.completionDateEstimated = false;
  }
  task.version++;
  task.updatedAt = stamp;
  const result = await db
    .prepare(
      `UPDATE tasks SET title=?,notes=?,tag_ids=?,bucket=?,scheduled_date=?,deadline=?,done=?,importance=?,
       version=version+1,updated_at=?,completed_at=?,completion_date_estimated=?,
       reminder_time=?,reminder_advance=?,reminder_date=?, ${reminderChanged ? resetReminder : ""}
       deleted_at=? WHERE id=? AND user_id=1 AND version=? AND deleted_at IS ?`,
    )
    .bind(
      task.title,
      task.notes,
      JSON.stringify(task.tagIds),
      task.bucket,
      task.date,
      task.deadline ?? null,
      task.done ? 1 : 0,
      task.importance,
      stamp,
      task.completedAt || null,
      task.completionDateEstimated ? 1 : 0,
      task.reminderTime || "",
      task.reminderAdvance || 0,
      task.reminderDate || "",
      task.deletedAt ?? null,
      id,
      version,
      original.deletedAt ?? null,
    )
    .run();
  if (!result.meta.changes) conflict();
  return task;
}

export async function trashTask(
  db: DB,
  id: string,
  request: Request,
  stamp: string,
) {
  const body = await input(request, ["version"]);
  const result = await db
    .prepare(
      "UPDATE tasks SET deleted_at=?,updated_at=?,version=version+1 WHERE id=? AND user_id=1 AND version=? AND deleted_at IS NULL",
    )
    .bind(stamp, stamp, id, integer(body.version))
    .run();
  if (!result.meta.changes) conflict();
}

export async function purgeTrashTask(
  db: DB,
  id: string,
  request: Request,
  now: Date,
) {
  const body = await input(request, ["version"]);
  const version = integer(body.version);
  const task = await findTrashTask(db, id, beijingDate(now));
  if (task.version !== version) conflict();
  const result = await db
    .prepare("DELETE FROM tasks WHERE id=? AND user_id=1 AND version=?")
    .bind(id, version)
    .run();
  if (!result.meta.changes) conflict();
}
