import {
  BLOG_TITLE_LIMIT,
  BLOG_CONTENT_LIMIT,
  type BlogFolder,
  type BlogPost,
  type BlogRevision,
  type BlogSummary,
} from "../../shared/contracts";
import { applyEdits, edits } from "../../shared/blogDiff";
import { input } from "./auth";
import { bad, HttpError, integer, text } from "./domain";

type DB = Pick<D1Database, "prepare" | "batch">;
const fields = "id, title, content, updated_at AS updatedAt, version";

export async function listBlogPosts(db: DB, query: string) {
  const { results } = await db
    .prepare(
      `SELECT id, title, folder_id AS folderId, substr(content, 1, 200) AS excerpt, updated_at AS updatedAt
     FROM blog_posts WHERE instr(lower(title),lower(?1)) OR instr(lower(content),lower(?1))
     ORDER BY updated_at DESC, id DESC`,
    )
    .bind(query.trim())
    .all<BlogSummary>();
  return results;
}

export async function loadBlogPost(db: DB, id: number) {
  const post = await db
    .prepare(`SELECT ${fields} FROM blog_posts WHERE id=?`)
    .bind(id)
    .first<BlogPost>();
  if (!post) throw new HttpError(404, "文章不存在", "not_found");
  return post;
}

function conflict(): never {
  throw new HttpError(409, "文章已修改或删除，请重新打开后再试", "conflict");
}

export async function writeBlogPost(
  db: DB,
  request: Request,
  stamp: string,
  id?: number,
) {
  const body = await input(
    request,
    id ? ["title", "content", "version"] : ["title", "content", "folderId"],
    256 * 1024,
  );
  const title = text(body.title).trim();
  const content = text(body.content);
  if (!title || title.length > BLOG_TITLE_LIMIT)
    bad(`标题需填写 1 至 ${BLOG_TITLE_LIMIT} 个字`);
  if (!content.trim() || content.length > BLOG_CONTENT_LIMIT)
    bad(`正文需填写 1 至 ${BLOG_CONTENT_LIMIT} 个字`);
  if (!id) {
    const post = await db
      .prepare(
        `INSERT INTO blog_posts (title, content, updated_at, folder_id)
         SELECT ?2, ?3, ?4, ?1 WHERE ${validFolder} RETURNING ${fields}`,
      )
      .bind(folderId(body.folderId ?? null), title, content, stamp)
      .first<BlogPost>();
    return post ?? missingFolder();
  }

  const version = integer(body.version);
  const row = await db
    .prepare(
      `SELECT ${fields}, (SELECT min(version) FROM blog_post_revisions WHERE post_id=?1) AS firstVersion
       FROM blog_posts WHERE id=?1 AND version=?2`,
    )
    .bind(id, version)
    .first<BlogPost & { firstVersion: number }>();
  if (!row) return conflict();
  const { firstVersion, ...current } = row;
  if (title === current.title && content === current.content) return current;

  const snapshot = (version + 1 - firstVersion) % 50 === 0;
  const payload = snapshot
    ? [title, content]
    : [edits(current.title, title), edits(current.content, content)];
  // Both statements must match the same original version, even if another
  // window saved between the read and the start of this batch.
  const [, saved] = await db.batch<BlogPost>([
    db
      .prepare(
        `INSERT INTO blog_post_revisions (post_id, version, updated_at, snapshot, payload)
       SELECT id, version+1, ?, ?, ? FROM blog_posts WHERE id=? AND version=?`,
      )
      .bind(stamp, Number(snapshot), JSON.stringify(payload), id, version),
    db
      .prepare(
        `UPDATE blog_posts SET title=?, content=?, updated_at=?, version=version+1
       WHERE id=? AND version=? RETURNING ${fields}`,
      )
      .bind(title, content, stamp, id, version),
  ]);
  return saved.results[0] ?? conflict();
}

export async function listBlogRevisions(db: DB, id: number) {
  const { results } = await db
    .prepare(
      `SELECT version, updated_at AS updatedAt FROM blog_post_revisions
     WHERE post_id=? ORDER BY version DESC`,
    )
    .bind(id)
    .all<BlogRevision>();
  if (!results.length) throw new HttpError(404, "文章不存在", "not_found");
  return results;
}

export async function loadBlogRevision(
  db: DB,
  id: number,
  version: number,
): Promise<BlogPost> {
  const { results } = await db
    .prepare(
      `SELECT version, updated_at AS updatedAt, snapshot, payload
     FROM blog_post_revisions WHERE post_id=?1 AND version BETWEEN
       (SELECT max(version) FROM blog_post_revisions
        WHERE post_id=?1 AND version<=?2 AND snapshot=1)
       AND ?2 ORDER BY version`,
    )
    .bind(id, version)
    .all<BlogRevision & { snapshot: number; payload: string }>();
  const last = results.at(-1);
  if (!last || last.version !== version)
    throw new HttpError(404, "文章版本不存在", "not_found");
  const [base, ...deltas] = results;
  if (!base.snapshot || base.version + deltas.length !== version)
    throw new HttpError(500, "文章版本记录不完整");
  let [title, content] = JSON.parse(base.payload) as [string, string];
  for (const row of deltas) {
    const [titleEdits, contentEdits] = JSON.parse(row.payload);
    title = applyEdits(title, titleEdits);
    content = applyEdits(content, contentEdits);
  }
  return { id, version, title, content, updatedAt: last.updatedAt };
}

export async function deleteBlogPost(db: DB, id: number, version: number) {
  const result = await db
    .prepare("DELETE FROM blog_posts WHERE id=? AND version=?")
    .bind(id, version)
    .run();
  if (!result.meta.changes) conflict();
}

const folderFields = "id, name, parent_id AS parentId";

export async function listBlogFolders(db: DB) {
  return (
    await db
      .prepare(`SELECT ${folderFields} FROM blog_folders ORDER BY name, id`)
      .all<BlogFolder>()
  ).results;
}

// ?1 是目标文件夹，null 表示顶层。存在性检查与写入在同一条语句中完成。
const validFolder =
  "(?1 IS NULL OR EXISTS (SELECT 1 FROM blog_folders WHERE id=?1))";

function folderId(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    return bad("文件夹编号无效");
  return value;
}

function missingFolder(): never {
  throw new HttpError(404, "文件夹不存在", "folder_not_found");
}

export async function writeBlogFolder(db: DB, request: Request, id?: number) {
  const body = await input(request, ["name", "parentId"]);
  const moving = "parentId" in body;
  const parent = folderId(body.parentId ?? null);
  const name =
    id && moving && !("name" in body) ? null : text(body.name).trim();
  if (name !== null && (!name || name.length > 60))
    bad("文件夹名称需填写 1 至 60 个字");

  if (!id) {
    const created = await db
      .prepare(
        `INSERT INTO blog_folders (name, parent_id)
         SELECT ?2, ?1 WHERE ${validFolder} RETURNING ${folderFields}`,
      )
      .bind(parent, name)
      .first<BlogFolder>();
    return created ?? missingFolder();
  }

  const saved = await db
    .prepare(
      `WITH RECURSIVE ancestors(id, parent_id) AS (
         SELECT id, parent_id FROM blog_folders WHERE id=?1
         UNION ALL
         SELECT f.id, f.parent_id FROM blog_folders f JOIN ancestors a ON f.id=a.parent_id
       )
       UPDATE blog_folders SET name=coalesce(?3, name),
         parent_id=CASE WHEN ?4 THEN ?1 ELSE parent_id END
       WHERE id=?2 AND ${validFolder} AND ?2 NOT IN (SELECT id FROM ancestors)
       RETURNING ${folderFields}`,
    )
    .bind(parent, id, name, Number(moving))
    .first<BlogFolder>();
  if (saved) return saved;
  if (
    parent !== null &&
    (await db
      .prepare(`SELECT 1 FROM blog_folders WHERE id=?2 AND ${validFolder}`)
      .bind(parent, id)
      .first())
  )
    bad("无法移动到自身或子文件夹");
  return missingFolder();
}

export async function deleteBlogFolder(db: DB, id: number) {
  await db.prepare("DELETE FROM blog_folders WHERE id=?").bind(id).run();
}

export async function moveBlogPost(db: DB, request: Request, id: number) {
  const body = await input(request, ["folderId"]);
  const folder = folderId(body.folderId);
  const result = await db
    .prepare(
      `UPDATE blog_posts SET folder_id=?1 WHERE id=?2 AND ${validFolder}`,
    )
    .bind(folder, id)
    .run();
  if (result.meta.changes) return;
  if (await db.prepare("SELECT 1 FROM blog_posts WHERE id=?").bind(id).first())
    missingFolder();
  throw new HttpError(404, "文章不存在", "not_found");
}
