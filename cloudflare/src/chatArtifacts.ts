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
  if (!files.length) return "";
  const base = "/api/chat/artifacts/" + id;
  const links = files.map(
    ({ name }) =>
      "[" + name + "](" + base + "/" + encodeURIComponent(name) + ")",
  );
  if (files.length > 1) links.push("[打包下载 ZIP](" + base + ")");
  return "\n\n" + links.join(" · ");
}

export function saveArtifacts(db: DB, id: string, files: Artifact[]) {
  return files.map(({ name, data }) =>
    db
      .prepare(
        "INSERT INTO ai_chat_artifacts(message_id,name,data) SELECT id,?,? FROM ai_chat_messages WHERE id=? AND role='assistant'",
      )
      .bind(name, data, id),
  );
}

export async function downloadArtifact(db: DB, id: string, name?: string) {
  const { results } = await db
    .prepare(
      `SELECT a.name,a.data,a.version FROM ai_chat_artifacts a
    JOIN ai_chat_messages m ON m.id=a.message_id
    JOIN ai_chat_sessions s ON s.id=m.session_id
    WHERE s.user_id=1 AND a.message_id=? AND (? IS NULL OR a.name=?) ORDER BY a.name`,
    )
    .bind(id, name ?? null, name ?? null)
    .all<{ name: string; data: number[]; version: number }>();
  if (!results.length)
    throw new HttpError(404, "文件不存在或会话已删除", "not_found");
  const bytes = name
    ? new Uint8Array(results[0].data)
    : zipSync(
        Object.fromEntries(
          results.map((f) => [f.name, new Uint8Array(f.data)]),
        ),
        { level: 0 },
      );
  return new Response(bytes, {
    headers: {
      ...(name && { ETag: `"${results[0].version}"` }),
      "Content-Type": name ? "application/octet-stream" : "application/zip",
      "Content-Disposition":
        "attachment; filename*=UTF-8''" +
        encodeURIComponent(name ?? "files.zip"),
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox",
    },
  });
}

export async function updateArtifact(
  db: DB,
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
  const expected = request.headers.get("If-Match");
  if (!expected) throw new HttpError(428, "请重新打开文件后再保存");
  const saved = await db
    .prepare(
      `UPDATE ai_chat_artifacts SET data=?1, version=version+1
     WHERE message_id=?2 AND name=?3 AND '"' || version || '"' = ?5 AND EXISTS (
       SELECT 1 FROM ai_chat_messages m JOIN ai_chat_sessions s ON s.id=m.session_id
       WHERE m.id=?2 AND s.user_id=1 AND m.role='assistant'
     ) AND (
       SELECT coalesce(sum(length(data)),0) FROM ai_chat_artifacts
       WHERE message_id=?2 AND name<>?3
     ) <= ?4 RETURNING version`,
    )
    .bind(bytes, id, name, SKILL_PACKAGE_MAX_BYTES - bytes.length, expected)
    .first<{ version: number }>();
  if (saved)
    return new Response(null, {
      status: 204,
      headers: { ETag: `"${saved.version}"` },
    });
  const file = await db
    .prepare(
      "SELECT version FROM ai_chat_artifacts WHERE message_id=? AND name=?",
    )
    .bind(id, name)
    .first<{ version: number }>();
  if (!file) throw new HttpError(404, "文件不存在或会话已删除", "not_found");
  if (expected !== `"${file.version}"`)
    throw new HttpError(
      412,
      "文件已在其他窗口修改。请保留本次修改，重新打开最新文件后再编辑。",
      "conflict",
    );
  throw new HttpError(413, "每条回复的文件合计不能超过 6 MB");
}
