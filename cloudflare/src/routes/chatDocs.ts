import { storeFile, withBase64, type FileRef } from "../chatFiles";
import { Hono } from "hono";
import {
  fileKind,
  maxImageLength,
  type ChatImage,
} from "../../../shared/chatAttachments.mjs";
import {
  CHAT_DOC_MAX_BYTES,
  CHAT_DOC_MAX_TITLE,
  type ChatDoc,
  type ChatDocSummary,
  type ChatDocVersion,
} from "../../../shared/chatDocs";
import type { AiChatSessionSummary } from "../../../shared/contracts";
import { findSession } from "../aiChat";
import { input, randomToken } from "../auth";
import { imageResponse, parseAttachments } from "../chatAttachments";
import { askChatDoc } from "../chatDocEdit";
import { HttpError, bad, integer, text } from "../domain";
import type { ApiEnv } from "../http";

const docs = "/sessions/:sessionId{[a-f0-9]{24}}/docs";
const item = `${docs}/:id{[a-f0-9]{24}}`;
const columns = "id, title, revision, updated_at AS updatedAt";

export const chatDocRoutes = new Hono<
  ApiEnv & { Variables: { docSession: AiChatSessionSummary } }
>();

chatDocRoutes.use(`${docs}/*`, async (c, next) => {
  const session = await findSession(c.var.db, c.req.param("sessionId"));
  if (session?.space !== "chat")
    throw new HttpError(404, "会话不存在", "not_found");
  c.set("docSession", session);
  await next();
});

chatDocRoutes.use(`${item}/*`, async (c, next) => {
  const doc = await c.var.db
    .prepare("SELECT 1 FROM ai_chat_docs WHERE id = ? AND session_id = ?")
    .bind(c.req.param("id"), c.var.docSession.id)
    .first();
  if (!doc) throw new HttpError(404, "文档不存在", "not_found");
  await next();
});

async function readDoc(request: Request) {
  const body = await input(
    request,
    request.method === "PUT"
      ? ["title", "data", "revision"]
      : ["title", "data"],
    CHAT_DOC_MAX_BYTES * 2,
  );
  const title = text(body.title);
  const data = text(body.data);
  if (title.length > CHAT_DOC_MAX_TITLE)
    bad(`文档标题不能超过 ${CHAT_DOC_MAX_TITLE} 字`);
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.fromBase64(data);
  } catch {
    return bad("文档数据格式不正确");
  }
  if (!bytes.length || bytes.toBase64() !== data) bad("文档数据格式不正确");
  if (bytes.length > CHAT_DOC_MAX_BYTES)
    throw new HttpError(413, "文档大小不能超过 1 MiB");
  return { title, data, bytes, revision: body.revision };
}

chatDocRoutes.get(docs, async (c) => {
  const { results } = await c.var.db
    .prepare(
      `SELECT ${columns} FROM ai_chat_docs
       WHERE session_id = ? ORDER BY updated_at DESC, rowid DESC`,
    )
    .bind(c.var.docSession.id)
    .all<ChatDocSummary>();
  return c.json(results);
});

chatDocRoutes.post(docs, async (c) => {
  const { title, data, bytes } = await readDoc(c.req.raw);
  const id = randomToken(12);
  const updatedAt = c.var.stamp;
  const key = await storeFile(c.var.db, c.env.FILES, "docs", bytes);
  await c.var.db
    .prepare(
      "INSERT INTO ai_chat_docs (id, session_id, title, data, updated_at,object_key) VALUES (?,?,?,'',?,?)",
    )
    .bind(id, c.var.docSession.id, title, updatedAt, key)
    .run();
  return c.json(
    { id, title, data, revision: 1, updatedAt } satisfies ChatDoc,
    201,
  );
});

chatDocRoutes.get(item, async (c) => {
  const doc = await c.var.db
    .prepare(
      `SELECT ${columns}, object_key,data FROM ai_chat_docs WHERE id = ?`,
    )
    .bind(c.req.param("id"))
    .first<ChatDoc & FileRef>();
  if (!doc) throw new HttpError(404, "文档不存在", "not_found");
  return c.json(await withBase64(c.env.FILES, doc));
});

chatDocRoutes.put(item, async (c) => {
  const { title, data, bytes, revision } = await readDoc(c.req.raw);
  const previous = integer(revision);
  const id = c.req.param("id");
  const updatedAt = c.var.stamp;
  const key = await storeFile(c.var.db, c.env.FILES, "docs", bytes);
  const result = await c.var.db
    .prepare(
      `UPDATE ai_chat_docs SET title = ?, data = '', object_key=?, revision = revision + 1, updated_at = ?
       WHERE id = ? AND session_id = ? AND revision = ?`,
    )
    .bind(title, key, updatedAt, id, c.var.docSession.id, previous)
    .run();
  if (!result.meta.changes)
    throw new HttpError(409, "文档已在其他窗口更新，请重新打开", "conflict");
  return c.json({
    id,
    title,
    data,
    revision: previous + 1,
    updatedAt,
  } satisfies ChatDoc);
});

chatDocRoutes.get(`${item}/versions`, async (c) => {
  const { results } = await c.var.db
    .prepare(
      `SELECT ${columns} FROM ai_chat_doc_versions WHERE id = ? ORDER BY revision DESC`,
    )
    .bind(c.req.param("id"))
    .all<ChatDocVersion>();
  return c.json(results);
});

chatDocRoutes.get(`${item}/versions/:revision{[1-9][0-9]{0,14}}`, async (c) => {
  const { id, revision } = c.req.param();
  const doc = await c.var.db
    .prepare(
      `SELECT ${columns}, object_key,data FROM ai_chat_doc_versions WHERE id = ? AND revision = ?`,
    )
    .bind(id, Number(revision))
    .first<ChatDoc & FileRef>();
  if (!doc) throw new HttpError(404, "文档版本不存在", "not_found");
  return c.json(await withBase64(c.env.FILES, doc));
});

chatDocRoutes.post(`${item}/ask`, async (c) => {
  const text = await askChatDoc(c.env.DB, c.var.docSession, c.req.raw);
  return c.json({ text });
});

chatDocRoutes.post(`${item}/images`, async (c) => {
  const file = await input(
    c.req.raw,
    ["name", "text", "images"],
    maxImageLength + 16384,
  );
  const [attachment] = parseAttachments([file]);
  const image = attachment.images?.[0];
  if (fileKind(attachment.name) !== "image" || !image)
    return bad("请选择图片文件");
  const { path, name } = attachment;
  const bytes = Uint8Array.fromBase64(image.data);
  const key = await storeFile(c.var.db, c.env.FILES, "doc_images", bytes);
  await c.var.db
    .prepare(
      "INSERT INTO ai_chat_doc_images (doc_id, path, mime_type, data,object_key) VALUES (?,?,?,'',?)",
    )
    .bind(c.req.param("id"), path, image.mimeType, key)
    .run();
  return c.json(
    {
      url: c.req.path + "/" + path,
      name,
      mime: image.mimeType,
      size: bytes.length,
    },
    201,
  );
});

chatDocRoutes.get(`${item}/images/:path{[a-f0-9]{16}}`, async (c) => {
  const { id, path } = c.req.param();
  const image = await c.var.db
    .prepare(
      "SELECT mime_type AS mimeType,object_key, data FROM ai_chat_doc_images WHERE doc_id = ? AND path = ?",
    )
    .bind(id, path)
    .first<ChatImage & FileRef>();
  if (!image) throw new HttpError(404, "文档图片不存在", "not_found");
  return imageResponse(await withBase64(c.env.FILES, image));
});
