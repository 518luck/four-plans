import { Buffer } from "node:buffer";
import { storeFile, fileBytes, type FileRef } from "./chatFiles";
import { unzipSync, zipSync } from "fflate";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  SKILL_PACKAGE_MAX_BYTES,
} from "../../shared/contracts";
import { readBoundedBytes } from "./auth";
import type { DB } from "./http";
import { HttpError } from "./domain";

export type Artifact = { name: string; data: Uint8Array };

export function artifactLinks(id: string, files: Artifact[]) {
  // Spills travel with the deliverables; a name in both keeps its first link.
  const unique = [...new Map(files.map((file) => [file.name, file])).values()];
  if (!unique.length) return "";
  const base = "/api/chat/artifacts/" + id;
  const links = unique.map(
    ({ name }) =>
      "[" + name + "](" + base + "/" + encodeURIComponent(name) + ")",
  );
  if (unique.length > 1) links.push("[打包下载 ZIP](" + base + ")");
  return "\n\n" + links.join(" · ");
}

export async function saveArtifacts(
  db: DB,
  bucket: R2Bucket,
  id: string,
  files: Artifact[],
) {
  const writes: D1PreparedStatement[] = [];
  for (const { name, data } of files) {
    const key = await storeFile(db, bucket, "artifacts", data);
    writes.push(
      db
        .prepare(
          "INSERT INTO ai_chat_artifacts(message_id,name,data,object_key,byte_size) SELECT id,?,X'',?,? FROM ai_chat_messages WHERE id=? AND role='assistant'",
        )
        .bind(name, key, data.length, id),
    );
  }
  return writes;
}
export async function saveSpills(
  db: DB,
  bucket: R2Bucket,
  id: string,
  files: Artifact[],
) {
  const writes: D1PreparedStatement[] = [];
  for (const { name, data } of files) {
    const key = await storeFile(db, bucket, "spills", data);
    writes.push(
      db
        .prepare(
          "INSERT INTO ai_chat_spills(message_id,name,object_key,byte_size) SELECT id,?,?,? FROM ai_chat_messages WHERE id=? AND role='assistant'",
        )
        .bind(name, key, data.length, id),
    );
  }
  return writes;
}
async function artifactBytes(
  bucket: R2Bucket,
  row: FileRef & { data: number[] },
) {
  return row.object_key
    ? fileBytes(bucket, row.object_key)
    : new Uint8Array(row.data);
}

export async function downloadArtifact(
  db: DB,
  bucket: R2Bucket,
  id: string,
  name?: string,
) {
  const { results } = await db
    .prepare(
      `SELECT a.name,a.object_key,a.data FROM ai_chat_artifacts a
    JOIN ai_chat_messages m ON m.id=a.message_id
    JOIN ai_chat_sessions s ON s.id=m.session_id
    WHERE s.user_id=1 AND a.message_id=? AND (? IS NULL OR a.name=?) ORDER BY a.name`,
    )
    .bind(id, name ?? null, name ?? null)
    .all<FileRef & { name: string; data: number[] }>();
  const spillQuery = `FROM ai_chat_spills sp
    JOIN ai_chat_messages m ON m.id=sp.message_id
    JOIN ai_chat_sessions s ON s.id=m.session_id
    WHERE s.user_id=1 AND m.role='assistant' AND sp.message_id=?`;
  if (name) {
    if (results.length)
      return fileResponse(await artifactBytes(bucket, results[0]), name);
    const spill = await db
      .prepare(`SELECT sp.object_key ${spillQuery} AND sp.name=?`)
      .bind(id, name)
      .first<{ object_key: string }>();
    if (!spill)
      throw new HttpError(404, "文件不存在或会话已删除", "not_found");
    return fileResponse(await fileBytes(bucket, spill.object_key), name);
  }
  const spills = await db
    .prepare(`SELECT sp.name,sp.object_key ${spillQuery} ORDER BY sp.name`)
    .bind(id)
    .all<{ name: string; object_key: string }>();
  if (!results.length && !spills.results.length)
    throw new HttpError(404, "文件不存在或会话已删除", "not_found");
  const names = new Set(results.map((row) => row.name));
  const entries: [string, Uint8Array][] = [];
  for (const row of results)
    entries.push([row.name, await artifactBytes(bucket, row)]);
  for (const row of spills.results)
    if (!names.has(row.name))
      entries.push([row.name, await fileBytes(bucket, row.object_key)]);
  const bytes = zipSync(Object.fromEntries(entries), { level: 0 });
  return fileResponse(bytes, "files.zip", true);
}

function fileResponse(bytes: Uint8Array, name: string, zip = false) {
  return new Response(bytes, {
    headers: {
      "Content-Type": zip ? "application/zip" : "application/octet-stream",
      "Content-Disposition":
        "attachment; filename*=UTF-8''" + encodeURIComponent(name),
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox",
    },
  });
}

export async function updateArtifact(
  db: DB,
  bucket: R2Bucket,
  id: string,
  name: string,
  request: Request,
) {
  const part = /\.docx$/i.test(name)
    ? "word/document.xml"
    : /\.xlsx$/i.test(name)
      ? "xl/workbook.xml"
      : null;
  if (!part) throw new HttpError(400, "只支持保存 Word 和 Excel 文件");
  const bytes = await readBoundedBytes(request, AI_CHAT_SKILL_FILE_MAX_BYTES);
  // Inspect the package directory without decompressing the document.
  const required = new Set(["[Content_Types].xml", part]);
  try {
    unzipSync(bytes, {
      filter(entry) {
        if (entry.originalSize) required.delete(entry.name);
        return false;
      },
    });
  } catch {
    throw new HttpError(400, "文件损坏，无法保存");
  }
  if (required.size) throw new HttpError(400, "文件格式与原文件不符");
  const current = await db
    .prepare(
      `SELECT a.data,a.object_key FROM ai_chat_artifacts a JOIN ai_chat_messages m ON m.id=a.message_id JOIN ai_chat_sessions s ON s.id=m.session_id
  WHERE a.message_id=? AND a.name=? AND s.user_id=1 AND m.role='assistant'`,
    )
    .bind(id, name)
    .first<FileRef & { data: number[] }>();
  if (!current) throw new HttpError(404, "文件不存在或会话已删除", "not_found");
  if (Buffer.from(bytes).equals(await artifactBytes(bucket, current))) return;
  const key = await storeFile(db, bucket, "artifacts", bytes);
  const result = await db
    .prepare(
      `UPDATE ai_chat_artifacts SET data=X'',object_key=?1,byte_size=?5,revision=revision+1
     WHERE message_id=?2 AND name=?3 AND EXISTS (
       SELECT 1 FROM ai_chat_messages m JOIN ai_chat_sessions s ON s.id=m.session_id
       WHERE m.id=?2 AND s.user_id=1 AND m.role='assistant'
     ) AND (
       SELECT coalesce(sum(coalesce(byte_size,length(data))),0) FROM ai_chat_artifacts
       WHERE message_id=?2 AND name<>?3
     ) <= ?4`,
    )
    .bind(key, id, name, SKILL_PACKAGE_MAX_BYTES - bytes.length, bytes.length)
    .run();
  if (!result.meta.changes) {
    const file = await db
      .prepare("SELECT 1 FROM ai_chat_artifacts WHERE message_id=? AND name=?")
      .bind(id, name)
      .first();
    if (!file) throw new HttpError(404, "文件不存在或会话已删除", "not_found");
    throw new HttpError(413, "每条回复的文件合计不能超过 6 MB");
  }
}

const sessionFiles = `FROM ai_chat_artifacts a
 JOIN ai_chat_messages m ON m.id=a.message_id
 JOIN ai_chat_sessions s ON s.id=m.session_id
 WHERE s.user_id=1 AND m.session_id=? AND m.role='assistant'`;
const newestFirst = "ORDER BY m.created_at DESC, m.rowid DESC, a.name";

export async function recentArtifacts(db: DB, sessionId: string) {
  const { results } = await db
    .prepare(
      `SELECT a.name, a.message_id AS messageId ${sessionFiles} ${newestFirst} LIMIT 8`,
    )
    .bind(sessionId)
    .all<{ name: string; messageId: string }>();
  return results;
}

// Fetch at tool execution time, so a manual save since the last turn is visible.
export async function artifactInput(
  db: DB,
  bucket: R2Bucket,
  sessionId: string | undefined,
  name: string,
  messageId?: string,
) {
  const file =
    sessionId &&
    (await db
      .prepare(
        `SELECT a.object_key,a.data,a.message_id AS messageId ${sessionFiles} AND a.name=? AND (? IS NULL OR a.message_id=?)
     ${newestFirst} LIMIT 1`,
      )
      .bind(sessionId, name, messageId ?? null, messageId ?? null)
      .first<FileRef & { data: number[]; messageId: string }>());
  if (file)
    return {
      data: await artifactBytes(bucket, file),
      messageId: file.messageId,
    };
  const spill =
    sessionId &&
    (await db
      .prepare(
        `SELECT s.object_key,s.message_id AS messageId FROM ai_chat_spills s
 JOIN ai_chat_messages m ON m.id=s.message_id
 JOIN ai_chat_sessions ss ON ss.id=m.session_id
 WHERE ss.user_id=1 AND m.session_id=? AND m.role='assistant' AND s.name=?
 AND (? IS NULL OR s.message_id=?)
 ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1`,
      )
      .bind(sessionId, name, messageId ?? null, messageId ?? null)
      .first<{ object_key: string; messageId: string }>());
  if (spill)
    return {
      data: await fileBytes(bucket, spill.object_key),
      messageId: spill.messageId,
    };
  throw new HttpError(400, "当前会话找不到文件：" + name);
}
