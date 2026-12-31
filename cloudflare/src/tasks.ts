import {
  DEFAULT_TASK_IMPORTANCE,
  PLAN_BUCKETS,
  type Tag,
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
import { validateTagIds } from "./tags";
import { loadRecurringSchedule } from "./recurringTasks";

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

export async function readTasks(db: DB): Promise<Task[]> {
  return (
    await db
      .prepare(
        `SELECT * FROM tasks WHERE user_id=1 ORDER BY deleted_at DESC, ${taskOrder}`,
      )
      .all<Row>()
  ).results.map(taskFromRow);
}

export async function findTask(db: DB, id: string): Promise<Task> {
  const row = await db
    .prepare("SELECT * FROM tasks WHERE id=? AND user_id=1")
    .bind(id)
    .first<Row>();
  if (!row) throw new HttpError(404, "这项计划已被移除", "not_found");
  return taskFromRow(row);
}

export async function shelveTask(
  db: DB,
  id: string,
  version: number,
  stamp: string,
) {
  const result = await shelveStatement(db, id, version, stamp).run();
  if (!result.meta.changes) conflict();
}

export function shelveStatement(
  db: DB,
  id: string,
  version: number,
  stamp: string,
  afterClaim = false,
) {
  return db
    .prepare(
      `UPDATE tasks SET shelved_at=?,deleted_at=NULL,updated_at=?,version=version+1
     WHERE user_id=1 AND id=? AND version=? AND recurring_id='' AND shelved_at IS NULL
       AND (done=0 OR deleted_at IS NOT NULL) ${afterClaim ? "AND changes()=1" : ""}`,
    )
    .bind(stamp, stamp, id, version);
}

type ReviewBox = "trash" | "shelved";

async function findReviewTask(
  db: DB,
  id: string,
  date: string,
  box: ReviewBox,
): Promise<Task> {
  const task = await findTask(db, id);
  if (taskPlacement(task, date) !== box) conflict();
  return task;
}

export async function restoreReviewTask(
  db: DB,
  id: string,
  request: Request,
  now: Date,
  box: ReviewBox,
) {
  const body = await input(request, ["version", "bucket"]);
  const version = integer(body.version);
  const today = beijingDate(now);
  const task = await findReviewTask(db, id, today, box);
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
      `UPDATE tasks SET bucket=?,scheduled_date=?,deadline=NULL,deleted_at=NULL,shelved_at=NULL,
       reminder_date=?,reminded_at=CASE WHEN ? THEN '' ELSE reminded_at END,updated_at=?,version=version+1
       WHERE id=? AND user_id=1 AND version=? AND deleted_at IS ?`,
    )
    .bind(
      bucket,
      date,
      reminderDate,
      Number(reminderDate !== previousReminderDate),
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
  const task = buildTask(
    body,
    stamp,
    await validateTagIds(db, "plan", body.tagIds),
  );
  await insertTask(db, task).run();
  return task;
}

export function buildTask(
  body: Record<string, unknown>,
  stamp: string,
  tagIds: string[] = [],
): Task {
  const task: Task = {
    id: randomToken(12),
    title: text(body.title),
    notes: text(body.notes, ""),
    tagIds,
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
  return task;
}

// Chat writes share the message transaction. A cancelled send inserts no user message.
export function insertTask(db: DB, task: Task, userMessageId?: string) {
  return db
    .prepare(
      `INSERT INTO tasks(id,user_id,title,notes,tag_ids,bucket,scheduled_date,importance,created_at,updated_at,reminder_time,reminder_advance,reminder_date)
       SELECT ?,1,?,?,?,?,?,?,?,?,?,?,?
       ${userMessageId ? "FROM ai_chat_messages WHERE id=?" : ""}`,
    )
    .bind(
      task.id,
      task.title,
      task.notes,
      JSON.stringify(task.tagIds),
      task.bucket,
      task.date,
      task.importance,
      task.createdAt,
      task.updatedAt,
      task.reminderTime || "",
      task.reminderAdvance || 0,
      task.reminderDate || "",
      ...(userMessageId ? [userMessageId] : []),
    );
}

export async function updateTask(
  db: DB,
  id: string,
  request: Request,
  now: Date,
  box?: ReviewBox,
): Promise<Task> {
  const body = await input(request, [
    ...taskFields,
    "version",
    ...(box ? [] : ["done", "deadline"]),
  ]);
  const version = integer(body.version);
  const today = beijingDate(now);
  const original = box
    ? await findReviewTask(db, id, today, box)
    : await findTask(db, id);
  if (!box && (original.deletedAt || original.shelvedAt))
    throw new HttpError(404, "这项计划已被移除", "not_found");
  if (original.version !== version) conflict();
  const task = await prepareTaskEdit(db, original, body, now, box);
  const result = await editStatement(db, original, task).run();
  if (!result.meta.changes) conflict();
  return task;
}

export async function prepareTaskEdit(
  db: DB,
  original: Task,
  body: Record<string, unknown>,
  now: Date,
  box?: ReviewBox,
  pendingTag?: Tag,
) {
  const stamp = now.toISOString();
  const today = beijingDate(now);
  const task = { ...original };
  if (body.title !== undefined) task.title = text(body.title);
  if (body.notes !== undefined) task.notes = text(body.notes);
  if (body.tagIds !== undefined)
    task.tagIds = await validateTagIds(db, "plan", body.tagIds, pendingTag);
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
  if (reminderChanged(original, task)) task.remindedAt = undefined;
  if (body.deadline !== undefined && body.deadline !== "") {
    const deadline = text(body.deadline);
    parseDate(deadline);
    if (task.bucket === "today" || task.done)
      bad("只能修改未完成的三天、周或月计划的剩余天数");
    if (deadline < today || deadline < task.date)
      bad("截止日期不能早于今天或计划开始日期");
    task.deadline = deadline;
  } else if (moved || body.deadline === "") {
    task.deadline = undefined;
  }
  if (box === "shelved" && moved) bad("请先恢复搁置的计划");
  if (box === "trash" && moved) {
    if (task.date < today) bad("请选择今天或之后的计划日期");
    task.deletedAt = undefined;
  }
  if (task.done !== original.done) {
    if (task.done && task.recurringId) {
      // 看板上的任务可以移动，打卡日以生成记录为准。
      const schedule = await loadRecurringSchedule(db, now);
      const upcoming = await db
        .prepare(
          "SELECT 1 FROM recurring_occurrences WHERE plan_id=? AND scheduled_date>? AND task_id=?",
        )
        .bind(task.recurringId, schedule.date, task.id)
        .first();
      if (upcoming) bad("不能为未来日期打卡");
    }
    task.completedAt = task.done ? stamp : undefined;
    task.completionDateEstimated = false;
  }
  task.version++;
  task.updatedAt = stamp;
  return task;
}

export function reminderChanged(original: Task, task: Task) {
  return (
    task.reminderTime !== original.reminderTime ||
    task.reminderDate !== original.reminderDate ||
    task.reminderAdvance !== original.reminderAdvance
  );
}

export function editStatement(
  db: DB,
  original: Task,
  task: Task,
  afterClaim = false,
) {
  return db
    .prepare(
      `UPDATE tasks SET title=?,notes=?,tag_ids=?,bucket=?,scheduled_date=?,deadline=?,done=?,importance=?,version=version+1,updated_at=?,completed_at=?,completion_date_estimated=?,reminder_time=?,reminder_advance=?,reminded_at=CASE WHEN ? THEN '' ELSE reminded_at END,reminder_date=?,deleted_at=? WHERE id=? AND user_id=1 AND version=? AND deleted_at IS ? ${afterClaim ? "AND changes()=1" : ""}`,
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
      task.updatedAt,
      task.completedAt || null,
      task.completionDateEstimated ? 1 : 0,
      task.reminderTime || "",
      task.reminderAdvance || 0,
      Number(reminderChanged(original, task)),
      task.reminderDate || "",
      task.deletedAt ?? null,
      original.id,
      original.version,
      original.deletedAt ?? null,
    );
}

export async function trashTask(
  db: DB,
  id: string,
  request: Request,
  stamp: string,
) {
  const body = await input(request, ["version"]);
  const result = await trashStatement(
    db,
    id,
    integer(body.version),
    stamp,
  ).run();
  if (!result.meta.changes) conflict();
}

export function trashStatement(
  db: DB,
  id: string,
  version: number,
  stamp: string,
  afterClaim = false,
) {
  return db
    .prepare(
      `UPDATE tasks SET shelved_at=NULL,deleted_at=?,updated_at=?,version=version+1 WHERE id=? AND user_id=1 AND version=? AND deleted_at IS NULL ${afterClaim ? "AND changes()=1" : ""}`,
    )
    .bind(stamp, stamp, id, version);
}

export async function purgeTrashTask(
  db: DB,
  id: string,
  request: Request,
  now: Date,
) {
  const body = await input(request, ["version"]);
  const version = integer(body.version);
  const task = await findReviewTask(db, id, beijingDate(now), "trash");
  if (task.version !== version) conflict();
  const result = await db
    .prepare("DELETE FROM tasks WHERE id=? AND user_id=1 AND version=?")
    .bind(id, version)
    .run();
  if (!result.meta.changes) conflict();
}
