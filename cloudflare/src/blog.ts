import {
  BLOG_TITLE_LIMIT,
  BLOG_CONTENT_LIMIT,
  type BlogPost,
  type BlogRevision,
  type BlogSummary,
} from "../../shared/contracts";
import { applyEdits, edits } from "../../shared/blogDiff";
import { input } from "./auth";
import { bad, HttpError, integer, text } from "./domain";

type DB = Pick<D1Database, "prepare" | "batch">;
const fields = "id, title, content, updated_at AS updatedAt, version";

// D1 写入全文时会替换孤立的代理项，但 JSON 增量会保留它，导致后续偏移量错位。
function hasUnpairedSurrogate(title: string, content: string) {
  return /\p{Surrogate}/u.test(title) || /\p{Surrogate}/u.test(content);
}

export async function listBlogPosts(db: DB, query: string) {
  const { results } = await db
    .prepare(
      `SELECT id, title, substr(content, 1, 200) AS excerpt, updated_at AS updatedAt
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
    id ? ["title", "content", "version"] : ["title", "content"],
    256 * 1024,
  );
  const title = text(body.title).trim();
  const content = text(body.content);
  if (!title || title.length > BLOG_TITLE_LIMIT)
    bad(`标题需填写 1 至 ${BLOG_TITLE_LIMIT} 个字`);
  if (!content.trim() || content.length > BLOG_CONTENT_LIMIT)
    bad(`正文需填写 1 至 ${BLOG_CONTENT_LIMIT} 个字`);
  if (hasUnpairedSurrogate(title, content))
    bad("标题或正文包含不完整的字符，请检查后再保存");
  if (!id) {
    return db
      .prepare(
        `INSERT INTO blog_posts (title, content, updated_at) VALUES (?, ?, ?) RETURNING ${fields}`,
      )
      .bind(title, content, stamp)
      .first<BlogPost>();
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
  const base = results[0];
  if (!base.snapshot || base.version + results.length - 1 !== version)
    throw new HttpError(500, "文章版本记录不完整");
  let title = "",
    content = "";
  for (const row of results) {
    const [titleData, contentData] = JSON.parse(row.payload);
    title = row.snapshot ? titleData : applyEdits(title, titleData);
    content = row.snapshot ? contentData : applyEdits(content, contentData);
    if (hasUnpairedSurrogate(title, content))
      throw new HttpError(500, "文章版本含有损坏的字符，无法还原");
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
