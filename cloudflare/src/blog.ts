import {
  BLOG_TITLE_LIMIT,
  BLOG_CONTENT_LIMIT,
  type BlogFolder,
  type BlogPost,
  type BlogPostVersion,
  type BlogRevision,
  type BlogSummary,
  type BlogTagRelation,
} from "../../shared/contracts";
import { applyEdits, edits } from "../../shared/blogDiff";
import { input } from "./auth";
import { bad, HttpError, integer, text } from "./domain";
import { validateTagIds } from "./tags";

type DB = Pick<D1Database, "prepare" | "batch">;
type TaggedRow<T> = Omit<T, "tagIds"> & { tag_ids: string };
const fields = "id, title, content, updated_at AS updatedAt, version, tag_ids";
const postTree = `WITH RECURSIVE subtree(id, version) AS (
  SELECT id, version FROM blog_posts WHERE id=?1
  UNION ALL
  SELECT p.id, p.version FROM blog_posts p JOIN subtree s ON p.parent_id=s.id
)`;

function withTags<T extends { tag_ids: string }>({ tag_ids, ...rest }: T) {
  return { ...rest, tagIds: JSON.parse(tag_ids) as string[] };
}

export async function listBlogTagRelations(db: DB): Promise<BlogTagRelation[]> {
  const { results } = await db
    .prepare(
      `SELECT id, title, updated_at AS updatedAt, tag_ids
       FROM blog_posts WHERE tag_ids <> '[]' ORDER BY updated_at DESC, id DESC`,
    )
    .all<TaggedRow<BlogTagRelation>>();
  return results.map(withTags);
}

export async function listBlogPosts(db: DB, query: string) {
  const { results } = await db
    .prepare(
      `SELECT id, title, version, tag_ids, folder_id AS folderId, parent_id AS parentId,
       substr(content, 1, 200) AS excerpt, updated_at AS updatedAt
     FROM blog_posts WHERE instr(lower(title),lower(?1)) OR instr(lower(content),lower(?1))
     ORDER BY updated_at DESC, id DESC`,
    )
    .bind(query.trim())
    .all<TaggedRow<BlogSummary>>();
  return results.map(withTags);
}

export async function loadBlogPost(db: DB, id: number) {
  const post = await db
    .prepare(`SELECT ${fields} FROM blog_posts WHERE id=?`)
    .bind(id)
    .first<TaggedRow<BlogPost>>();
  if (!post) throw new HttpError(404, "文章不存在", "not_found");
  return withTags(post);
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
    id
      ? ["title", "content", "version", "tagIds"]
      : ["title", "content", "folderId", "parentId", "tagIds"],
    256 * 1024,
  );
  const title = text(body.title).trim();
  const content = text(body.content);
  if (!title || title.length > BLOG_TITLE_LIMIT)
    bad(`标题需填写 1 至 ${BLOG_TITLE_LIMIT} 个字`);
  if (!content.trim() || content.length > BLOG_CONTENT_LIMIT)
    bad(`正文需填写 1 至 ${BLOG_CONTENT_LIMIT} 个字`);
  if (!id) {
    const { folder, parent } = await postLocation(db, body);
    const ids = await validateTagIds(db, "blog", body.tagIds);
    const post = await db
      .prepare(
        `INSERT INTO blog_posts (title, content, updated_at, folder_id, parent_id, tag_ids)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING ${fields}`,
      )
      .bind(title, content, stamp, folder, parent, JSON.stringify(ids))
      .first<TaggedRow<BlogPost>>();
    if (!post)
      throw new HttpError(500, "文章未保存", "invalid", {
        reason: "post_not_saved",
      });
    return withTags(post);
  }

  const version = integer(body.version);
  const row = await db
    .prepare(
      `SELECT ${fields}, (SELECT min(version) FROM blog_post_revisions WHERE post_id=?1) AS firstVersion
       FROM blog_posts WHERE id=?1 AND version=?2`,
    )
    .bind(id, version)
    .first<TaggedRow<BlogPost> & { firstVersion: number }>();
  if (!row) return conflict();
  const { firstVersion, ...current } = row;
  const tags =
    body.tagIds === undefined
      ? null
      : JSON.stringify(await validateTagIds(db, "blog", body.tagIds));
  // Tags, like folders, do not create a new version of the article text.
  if (title === current.title && content === current.content) {
    if (tags === null || tags === current.tag_ids) return withTags(current);
    const result = await db
      .prepare("UPDATE blog_posts SET tag_ids=? WHERE id=? AND version=?")
      .bind(tags, id, version)
      .run();
    if (!result.meta.changes) return conflict();
    return withTags({ ...current, tag_ids: tags });
  }

  const snapshot = (version + 1 - firstVersion) % 50 === 0;
  const payload = snapshot
    ? [title, content]
    : [edits(current.title, title), edits(current.content, content)];
  // Both statements must match the same original version, even if another
  // window saved between the read and the start of this batch.
  const [, saved] = await db.batch<TaggedRow<BlogPost>>([
    db
      .prepare(
        `INSERT INTO blog_post_revisions (post_id, version, updated_at, snapshot, payload)
       SELECT id, version+1, ?, ?, ? FROM blog_posts WHERE id=? AND version=?`,
      )
      .bind(stamp, Number(snapshot), JSON.stringify(payload), id, version),
    db
      .prepare(
        `UPDATE blog_posts SET title=?, content=?, updated_at=?, tag_ids=COALESCE(?,tag_ids), version=version+1
       WHERE id=? AND version=? RETURNING ${fields}`,
      )
      .bind(title, content, stamp, tags, id, version),
  ]);
  return saved.results[0] ? withTags(saved.results[0]) : conflict();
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
): Promise<BlogPostVersion> {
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
    throw new HttpError(500, "文章版本记录不完整", "invalid", {
      reason: "incomplete_history",
    });
  let [title, content] = JSON.parse(base.payload) as [string, string];
  for (const row of deltas) {
    const [titleEdits, contentEdits] = JSON.parse(row.payload);
    title = applyEdits(title, titleEdits);
    content = applyEdits(content, contentEdits);
  }
  return { id, version, title, content, updatedAt: last.updatedAt };
}

export async function deleteBlogPost(db: DB, request: Request, id: number) {
  const { version, descendants = [] } = await input(
    request,
    ["version", "descendants"],
    256 * 1024,
  );
  if (!Array.isArray(descendants)) return bad("子文章列表无效");
  const confirmed = descendants
    .map((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2)
        return bad("子文章列表无效");
      return [integer(pair[0]), integer(pair[1])];
    })
    .sort((a, b) => a[0] - b[0]);
  // Check the exact set the user confirmed before the foreign key cascades.
  const result = await db
    .prepare(
      `${postTree}
       DELETE FROM blog_posts WHERE id=?1 AND version=?2 AND (
         SELECT json_group_array(json_array(id, version))
         FROM (SELECT id, version FROM subtree WHERE id<>?1 ORDER BY id)
       )=?3`,
    )
    .bind(id, integer(version), JSON.stringify(confirmed))
    .run();
  if (!result.meta.changes)
    throw new HttpError(
      409,
      "文章或子文章已变更，请重新核对后再删除",
      "conflict",
    );
}

const folderFields = "id, name, parent_id AS parentId";

export async function listBlogFolders(db: DB) {
  return (
    await db
      .prepare(`SELECT ${folderFields} FROM blog_folders ORDER BY name, id`)
      .all<BlogFolder>()
  ).results;
}

async function folderId(db: DB, value: unknown) {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    return bad("文件夹编号无效");
  if (
    !(await db
      .prepare("SELECT id FROM blog_folders WHERE id=?")
      .bind(value)
      .first())
  )
    throw new HttpError(404, "文件夹不存在", "not_found");
  return value;
}

export async function writeBlogFolder(db: DB, request: Request, id?: number) {
  const body = await input(request, ["name", "parentId"]);
  if (id && "parentId" in body) {
    const parent = await folderId(db, body.parentId);
    const moved = await db
      .prepare(
        `WITH RECURSIVE subtree(id) AS (
      SELECT ?1 UNION ALL SELECT f.id FROM blog_folders f JOIN subtree s ON f.parent_id=s.id
    ) UPDATE blog_folders SET parent_id=?2 WHERE id=?1
    AND (?2 IS NULL OR ?2 NOT IN (SELECT id FROM subtree)) RETURNING ${folderFields}`,
      )
      .bind(id, parent)
      .first<BlogFolder>();
    if (!moved) bad("无法移动到自身或子文件夹");
    return moved;
  }
  const name = text(body.name).trim();
  if (!name || name.length > 60) bad("文件夹名称需填写 1 至 60 个字");
  const saved = id
    ? await db
        .prepare(
          `UPDATE blog_folders SET name=? WHERE id=? RETURNING ${folderFields}`,
        )
        .bind(name, id)
        .first<BlogFolder>()
    : await db
        .prepare(
          `INSERT INTO blog_folders (name,parent_id) VALUES (?,?) RETURNING ${folderFields}`,
        )
        .bind(name, await folderId(db, body.parentId ?? null))
        .first<BlogFolder>();
  if (!saved) throw new HttpError(404, "文件夹不存在", "not_found");
  return saved;
}

export async function deleteBlogFolder(db: DB, id: number) {
  await db.prepare("DELETE FROM blog_folders WHERE id=?").bind(id).run();
}

async function postLocation(db: DB, body: Record<string, unknown>) {
  const parent = body.parentId ?? null;
  if (parent === null)
    return { folder: await folderId(db, body.folderId ?? null), parent };
  if (body.folderId != null) return bad("文章不能同时指定文件夹和父文章");
  if (typeof parent !== "number" || !Number.isSafeInteger(parent) || parent < 1)
    return bad("父文章编号无效");
  if (
    !(await db
      .prepare("SELECT id FROM blog_posts WHERE id=?")
      .bind(parent)
      .first())
  )
    throw new HttpError(404, "父文章不存在", "not_found");
  return { folder: null, parent };
}

export async function moveBlogPost(db: DB, request: Request, id: number) {
  const body = await input(request, ["folderId", "parentId"]);
  if (!("folderId" in body || "parentId" in body)) return bad("请选择移动位置");
  const { folder, parent } = await postLocation(db, body);
  const moved = await db
    .prepare(
      `${postTree}
       UPDATE blog_posts SET parent_id=?2, folder_id=?3 WHERE id=?1
       AND (?2 IS NULL OR ?2 NOT IN (SELECT id FROM subtree)) RETURNING id`,
    )
    .bind(id, parent, folder)
    .first();
  if (!moved) {
    await loadBlogPost(db, id);
    bad("无法移动到自身或子文章");
  }
}
