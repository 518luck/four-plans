import {
  BLOG_TITLE_LIMIT,
  BLOG_CONTENT_LIMIT,
  type BlogPost,
  type BlogSummary,
} from "../../shared/contracts";
import { input } from "./auth";
import { bad, HttpError, integer, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
const fields = "id, title, content, updated_at AS updatedAt, version";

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
  const statement = id
    ? db
        .prepare(
          `UPDATE blog_posts SET title=?, content=?, updated_at=?, version=version+1
       WHERE id=? AND version=? RETURNING ${fields}`,
        )
        .bind(title, content, stamp, id, integer(body.version))
    : db
        .prepare(
          `INSERT INTO blog_posts (title, content, updated_at) VALUES (?, ?, ?) RETURNING ${fields}`,
        )
        .bind(title, content, stamp);
  return (await statement.first<BlogPost>()) ?? conflict();
}

export async function deleteBlogPost(db: DB, id: number, version: number) {
  const result = await db
    .prepare("DELETE FROM blog_posts WHERE id=? AND version=?")
    .bind(id, version)
    .run();
  if (!result.meta.changes) conflict();
}
