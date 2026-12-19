import {
  TAG_NAME_LIMIT,
  type Tag,
  type TagScope,
} from "../../shared/contracts";
import { input, randomToken } from "./auth";
import { bad, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
const fields = "id, scope, name, color, description, created_at AS createdAt";

export async function listTags(db: DB, scope?: TagScope): Promise<Tag[]> {
  const { results } = await db
    .prepare(
      `SELECT ${fields} FROM tags WHERE user_id=1 AND (?1 IS NULL OR scope=?1)
       ORDER BY name, scope, id`,
    )
    .bind(scope ?? null)
    .all<Tag>();
  return results;
}

export async function validateTagIds(
  db: DB,
  scope: TagScope,
  value: unknown,
  pending?: Tag,
): Promise<string[]> {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return bad("标签格式不正确");
  const ids = [...new Set(value.map((id) => text(id)))];
  const stored = ids.filter(
    (id) => pending?.scope !== scope || id !== pending.id,
  );
  if (stored.length) {
    const row = await db
      .prepare(
        "SELECT COUNT(*) AS count FROM tags WHERE user_id=1 AND scope=? AND id IN (SELECT value FROM json_each(?))",
      )
      .bind(scope, JSON.stringify(stored))
      .first<{ count: number }>();
    if (row?.count !== stored.length)
      bad("所选标签不存在或分类不符，请重新选择");
  }
  return ids;
}

function tagScope(value: unknown): TagScope {
  if (value !== "plan" && value !== "blog") return bad("请选择标签分类");
  return value;
}

function tagColor(value: unknown): string {
  const color = text(value).trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(color)) bad("请输入有效的标签颜色（#RRGGBB）");
  return color;
}

function tagName(value: unknown): string {
  const name = text(value).trim();
  if (!name || [...name].length > TAG_NAME_LIMIT)
    bad(`标签名称需要 1–${TAG_NAME_LIMIT} 个字`);
  return name;
}

function duplicateTag(): never {
  throw new HttpError(409, "该分类下已存在同名标签", "conflict");
}

const tagFields = ["scope", "name", "color", "description"];
const linked = `EXISTS (
    SELECT 1 FROM tasks, json_each(tasks.tag_ids) WHERE tasks.user_id=1 AND value=?1
  ) OR EXISTS (
    SELECT 1 FROM blog_posts, json_each(blog_posts.tag_ids) WHERE value=?1
  )`;

export async function createTag(
  db: DB,
  request: Request,
  createdAt: string,
): Promise<Tag> {
  const body = await input(request, tagFields);
  const tag = await insertTag(db, buildTag(body, createdAt)).first<Tag>();
  return tag ?? duplicateTag();
}

export function buildTag(
  body: Record<string, unknown>,
  createdAt: string,
): Tag {
  return {
    id: randomToken(12),
    scope: tagScope(body.scope),
    name: tagName(body.name),
    color: tagColor(body.color),
    description: text(body.description, "").trim(),
    createdAt,
  };
}

export function insertTag(db: DB, tag: Tag, userMessageId?: string) {
  return db
    .prepare(
      `INSERT INTO tags(id,user_id,scope,name,color,description,created_at)
       SELECT ?,1,?,?,?,?,?
       ${userMessageId ? "FROM ai_chat_messages WHERE id=?" : "WHERE 1 ON CONFLICT(user_id,scope,name) DO NOTHING"}
       RETURNING ${fields}`,
    )
    .bind(
      tag.id,
      tag.scope,
      tag.name,
      tag.color,
      tag.description,
      tag.createdAt,
      ...(userMessageId ? [userMessageId] : []),
    );
}

export async function updateTag(
  db: DB,
  id: string,
  request: Request,
): Promise<Tag> {
  const body = await input(request, tagFields);
  if (!Object.keys(body).length) bad("请提供要修改的标签内容");
  const scope = body.scope === undefined ? null : tagScope(body.scope);
  const name = body.name === undefined ? null : tagName(body.name);
  const color = body.color === undefined ? null : tagColor(body.color);
  const description =
    body.description === undefined ? null : text(body.description).trim();
  const tag = await db
    .prepare(
      `UPDATE OR IGNORE tags
       SET scope=COALESCE(?2,scope), name=COALESCE(?3,name),
           color=COALESCE(?4,color), description=COALESCE(?5,description)
       WHERE id=?1 AND user_id=1 AND (?2 IS NULL OR scope=?2 OR NOT (${linked}))
       RETURNING ${fields}`,
    )
    .bind(id, scope, name, color, description)
    .first<Tag>();
  if (tag) return tag;
  const current = await db
    .prepare(
      `SELECT scope, (${linked}) AS linked FROM tags WHERE id=?1 AND user_id=1`,
    )
    .bind(id)
    .first<{ scope: TagScope; linked: number }>();
  if (!current) throw new HttpError(404, "标签不存在", "not_found");
  if (scope && current.scope !== scope && current.linked)
    throw new HttpError(
      409,
      "请先从关联计划或文章中移除标签，再更改分类",
      "conflict",
    );
  return duplicateTag();
}

export async function deleteTags(
  db: DB & Pick<D1Database, "batch">,
  ids: string[],
): Promise<number> {
  const selection = JSON.stringify(ids);
  const selected =
    "SELECT id FROM tags WHERE user_id=1 AND scope=? AND id IN (SELECT value FROM json_each(?))";
  const [, , removed] = await db.batch([
    db
      .prepare(
        `WITH selected_tags AS (${selected})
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
      .bind("plan", selection),
    db
      .prepare(
        `WITH selected_tags AS (${selected})
         UPDATE blog_posts
         SET tag_ids=(
           SELECT json_group_array(value) FROM json_each(blog_posts.tag_ids)
           WHERE value NOT IN (SELECT id FROM selected_tags)
         )
         WHERE EXISTS (
           SELECT 1 FROM json_each(blog_posts.tag_ids) WHERE value IN (SELECT id FROM selected_tags)
         )`,
      )
      .bind("blog", selection),
    db
      .prepare(
        "DELETE FROM tags WHERE user_id=1 AND id IN (SELECT value FROM json_each(?))",
      )
      .bind(selection),
  ]);
  return removed.meta.changes;
}
