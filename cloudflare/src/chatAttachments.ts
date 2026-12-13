import {
  attachmentError,
  maxAttachments,
  type ChatAttachment,
  type ChatTextFile,
} from "../../shared/chatAttachments.mjs";
import { randomToken } from "./auth";
import { bad, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
export type PendingFile = ChatAttachment & { text: string };

export function parseAttachments(input: unknown): PendingFile[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > maxAttachments)
    return bad("每条消息最多添加 4 个附件");
  const files: ChatTextFile[] = input.map((file) => ({
    name: text(file?.name).trim(),
    text: text(file?.text),
  }));
  const error = attachmentError(files);
  if (error) bad(error);
  return files.map(({ name, text }) => ({
    name,
    text,
    path: randomToken(8),
    size: Array.from(text).length,
    lines: text.split(/\r\n?|\n/).length,
  }));
}

export function fileInfo({
  path,
  name,
  lines,
  size,
}: ChatAttachment): ChatAttachment {
  return { path, name, lines, size };
}

// Only a successful send inserts this fresh user message in the same batch.
export function saveAttachments(
  db: DB,
  messageId: string,
  files: PendingFile[],
) {
  return files.map((file) =>
    db
      .prepare(
        `INSERT INTO ai_chat_attachments(path,message_id,name,lines,size,content)
    SELECT ?,id,?,?,?,? FROM ai_chat_messages WHERE id=?`,
      )
      .bind(file.path, file.name, file.lines, file.size, file.text, messageId),
  );
}

const fromFiles = `FROM ai_chat_attachments AS file
  JOIN ai_chat_messages AS msg ON msg.id=file.message_id`;

export async function listAttachments(
  db: DB,
  sessionId: string,
  limit: number,
  offset = 0,
) {
  const { results } = await db
    .prepare(
      `SELECT file.path,file.name,file.lines,file.size ${fromFiles}
     WHERE msg.session_id=? ORDER BY msg.rowid DESC,file.rowid LIMIT ? OFFSET ?`,
    )
    .bind(sessionId, limit, offset)
    .all<ChatAttachment>();
  return results;
}

export async function readAttachment(db: DB, sessionId: string, path: string) {
  const file = await db
    .prepare(
      `SELECT file.name,file.content AS text ${fromFiles}
     JOIN ai_chat_sessions AS session ON session.id=msg.session_id
     WHERE session.user_id=1 AND session.id=? AND file.path=?`,
    )
    .bind(sessionId, path)
    .first<ChatTextFile>();
  if (!file) throw new HttpError(404, "当前会话中没有该附件", "not_found");
  return file;
}

// Project only metadata into chat history, never the original file contents.
export const attachmentColumns = `(SELECT json_group_array(json_object(
  'path',file.path,'name',file.name,'lines',file.lines,'size',file.size))
  FROM ai_chat_attachments AS file WHERE file.message_id=message.id) AS attachments_json`;
