import { storeFile, fileBytes, withBase64, type FileRef } from "./chatFiles";
import type {
  FileAttachmentRef,
  ImageMediaType,
} from "@deepseek-ai/dsh-attachment";
import {
  attachmentError,
  maxAttachments,
  type ChatImage,
  type ChatAttachment,
  type ChatFile,
} from "../../shared/chatAttachments.mjs";
import { randomToken } from "./auth";
import { bad, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
// The browser submits PNG/JPEG. DSH can normalize a stored image to WebP.
type StoredImage = { data: string; mimeType: ImageMediaType };
export type PendingFile = ChatAttachment & {
  text: string;
  images?: StoredImage[];
  originalStream?: AsyncIterable<Uint8Array>;
  original?: FileAttachmentRef;
};

function validImage({ data, mimeType }: ChatImage) {
  try {
    const raw = atob(data);
    return mimeType === "image/png"
      ? raw.startsWith("\x89PNG\r\n\x1a\n") && raw.slice(12, 16) === "IHDR"
      : raw.startsWith("\xff\xd8\xff") && raw.endsWith("\xff\xd9");
  } catch {
    return false;
  }
}

export function parseAttachments(input: unknown): PendingFile[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > maxAttachments)
    return bad("每条消息最多添加 4 个附件");
  const files: ChatFile[] = input.map((file) => ({
    name: text(file?.name).trim(),
    text: text(file?.text),
    images: Array.isArray(file?.images) ? file.images : [],
  }));
  const error = attachmentError(files);
  if (error) bad(error);
  return files.map(({ name, text, images }) => {
    if (images?.some((image) => !validImage(image)))
      return bad("附件图片格式无效");
    return {
      name,
      text,
      images,
      path: randomToken(8),
      size: Array.from(text).length,
      lines: text ? text.split(/\r\n?|\n/).length : 0,
      pages: images?.length ?? 0,
    };
  });
}

export function fileInfo({
  path,
  name,
  lines,
  size,
  pages,
}: ChatAttachment): ChatAttachment {
  return { path, name, lines, size, pages };
}

export async function saveAttachments(
  db: DB,
  bucket: R2Bucket,
  messageId: string,
  files: PendingFile[],
) {
  const writes: D1PreparedStatement[] = [];
  for (const file of files) {
    const key = await storeFile(
      db,
      bucket,
      "attachments",
      new TextEncoder().encode(file.text),
    );
    writes.push(
      db
        .prepare(
          `INSERT INTO ai_chat_attachments(path,message_id,name,lines,size,content,pages,object_key)
      SELECT ?,id,?,?,?,'',?,? FROM ai_chat_messages WHERE id=?`,
        )
        .bind(
          file.path,
          file.name,
          file.lines,
          file.size,
          file.pages,
          key,
          messageId,
        ),
    );
    for (const [i, image] of (file.images ?? []).entries()) {
      const imageKey = await storeFile(
        db,
        bucket,
        "attachment_images",
        Uint8Array.fromBase64(image.data),
      );
      writes.push(
        db
          .prepare(
            `INSERT INTO ai_chat_attachment_images(path,page,mime_type,data,object_key)
      SELECT path,?,?,'',? FROM ai_chat_attachments WHERE path=? AND message_id=?`,
          )
          .bind(i + 1, image.mimeType, imageKey, file.path, messageId),
      );
    }
  }
  return writes;
}

const fromFiles = `FROM ai_chat_attachments AS file
  JOIN ai_chat_messages AS msg ON msg.id=file.message_id
  JOIN ai_chat_sessions AS session ON session.id=msg.session_id`;

export async function listAttachments(
  db: DB,
  sessionId: string,
  limit: number,
  offset = 0,
) {
  const { results } = await db
    .prepare(
      `SELECT file.path,file.name,file.lines,file.size,file.pages ${fromFiles}
     WHERE session.user_id=1 AND msg.session_id=? ORDER BY msg.rowid DESC,file.rowid LIMIT ? OFFSET ?`,
    )
    .bind(sessionId, limit, offset)
    .all<ChatAttachment>();
  return results;
}
const matchFile =
  "WHERE session.user_id=1 AND msg.session_id=? AND file.path=?";
export async function readAttachment(
  db: DB,
  bucket: R2Bucket,
  sessionId: string,
  path: string,
) {
  const file = await db
    .prepare(
      `SELECT file.name,file.object_key,file.content AS text ${fromFiles} ${matchFile}`,
    )
    .bind(sessionId, path)
    .first<ChatFile & FileRef>();
  if (!file) throw new HttpError(404, "当前会话中没有该附件", "not_found");
  return {
    name: file.name,
    text: file.object_key
      ? new TextDecoder().decode(await fileBytes(bucket, file.object_key))
      : file.text,
  };
}

export async function readImage(
  db: DB,
  bucket: R2Bucket,
  sessionId: string,
  path: string,
  page: number,
) {
  const image = await db
    .prepare(
      `SELECT img.mime_type AS mimeType,img.object_key,img.data ${fromFiles}
    JOIN ai_chat_attachment_images img ON img.path=file.path ${matchFile} AND img.page=?`,
    )
    .bind(sessionId, path, page)
    .first<StoredImage & FileRef>();
  if (!image)
    throw new HttpError(404, "当前会话中没有该图片或页码", "not_found");
  return withBase64(bucket, image);
}

export function imageResponse(image: StoredImage) {
  return new Response(Uint8Array.fromBase64(image.data), {
    headers: {
      "Content-Type": image.mimeType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const attachmentColumns = `(SELECT json_group_array(json_object(
  'path',file.path,'name',file.name,'lines',file.lines,'size',file.size,'pages',file.pages))
  FROM ai_chat_attachments AS file WHERE file.message_id=message.id) AS attachments_json`;
