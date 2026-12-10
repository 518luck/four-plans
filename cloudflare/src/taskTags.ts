import { TASK_TAG_NAME_LIMIT, type TaskTag } from "../../shared/contracts";
import { input, randomToken } from "./auth";
import { bad, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;

export async function listTaskTags(db: DB): Promise<TaskTag[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, color, description, created_at AS createdAt
       FROM task_tags WHERE user_id=1 ORDER BY name,id`,
    )
    .all<TaskTag>();
  return results;
}

export async function taskTagIds(db: DB, value: unknown): Promise<string[]> {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return bad("计划标签格式不正确");
  const ids = [...new Set(value.map((id) => text(id)))];
  if (ids.length) {
    const row = await db
      .prepare(
        "SELECT COUNT(*) AS count FROM task_tags WHERE user_id=1 AND id IN (SELECT value FROM json_each(?))",
      )
      .bind(JSON.stringify(ids))
      .first<{ count: number }>();
    if (row?.count !== ids.length) bad("所选标签不存在，请重新选择");
  }
  return ids;
}

function tagColor(value: unknown): string {
  const color = text(value).trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(color)) bad("请输入有效的标签颜色（#RRGGBB）");
  return color;
}

function tagName(value: unknown): string {
  const name = text(value).trim();
  if (!name || [...name].length > TASK_TAG_NAME_LIMIT)
    bad(`标签名称需要 1–${TASK_TAG_NAME_LIMIT} 个字`);
  return name;
}

function duplicateTag(): never {
  throw new HttpError(409, "已存在同名标签", "conflict");
}

export async function createTaskTag(
  db: DB,
  request: Request,
  createdAt: string,
): Promise<TaskTag> {
  const body = await input(request, ["name", "color", "description"]);
  const tag = await db
    .prepare(
      `INSERT INTO task_tags(id,user_id,name,color,description,created_at)
       VALUES(?,1,?,?,?,?)
       ON CONFLICT(user_id,name) DO NOTHING
       RETURNING id, name, color, description, created_at AS createdAt`,
    )
    .bind(
      randomToken(12),
      tagName(body.name),
      tagColor(body.color),
      text(body.description, "").trim(),
      createdAt,
    )
    .first<TaskTag>();
  if (!tag) return duplicateTag();
  return tag;
}

export async function updateTaskTag(
  db: DB,
  id: string,
  request: Request,
): Promise<TaskTag> {
  const body = await input(request, ["name", "color", "description"]);
  const name = body.name === undefined ? null : tagName(body.name);
  const color = body.color === undefined ? null : tagColor(body.color);
  const description =
    body.description === undefined ? null : text(body.description).trim();
  if (name === null && color === null && description === null)
    bad("请提供要修改的标签内容");
  const tag = await db
    .prepare(
      `UPDATE task_tags
       SET name=COALESCE(?2,name), color=COALESCE(?3,color),
           description=COALESCE(?4,description)
       WHERE id=?1 AND user_id=1
         AND NOT EXISTS (
           SELECT 1 FROM task_tags WHERE user_id=1 AND name=?2 AND id<>?1
         )
       RETURNING id, name, color, description, created_at AS createdAt`,
    )
    .bind(id, name, color, description)
    .first<TaskTag>();
  if (tag) return tag;
  const exists = await db
    .prepare("SELECT id FROM task_tags WHERE id=? AND user_id=1")
    .bind(id)
    .first();
  if (!exists) throw new HttpError(404, "标签不存在", "not_found");
  return duplicateTag();
}

export async function deleteTaskTag(
  db: DB & Pick<D1Database, "batch">,
  id: string,
): Promise<void> {
  if (!(await deleteTaskTags(db, [id])))
    throw new HttpError(404, "标签不存在", "not_found");
}

export async function deleteTaskTags(
  db: DB & Pick<D1Database, "batch">,
  ids: string[],
): Promise<number> {
  const selection = JSON.stringify(ids);
  const [, removed] = await db.batch([
    db
      .prepare(
        `WITH selected_tags AS (
           SELECT id FROM task_tags WHERE user_id=1 AND id IN (SELECT value FROM json_each(?))
         )
         UPDATE tasks
         SET tag_ids=(
               SELECT json_group_array(value) FROM json_each(tasks.tag_ids)
               WHERE value NOT IN (SELECT id FROM selected_tags)
             ),
             version=version+1
         WHERE user_id=1
           AND EXISTS (
             SELECT 1 FROM json_each(tasks.tag_ids) WHERE value IN (SELECT id FROM selected_tags)
           )`,
      )
      .bind(selection),
    db
      .prepare(
        "DELETE FROM task_tags WHERE user_id=1 AND id IN (SELECT value FROM json_each(?))",
      )
      .bind(selection),
  ]);
  return removed.meta.changes;
}
