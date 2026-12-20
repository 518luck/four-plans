import { zipSync } from "fflate";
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
      `SELECT a.name,a.data FROM ai_chat_artifacts a
    JOIN ai_chat_messages m ON m.id=a.message_id
    JOIN ai_chat_sessions s ON s.id=m.session_id
    WHERE s.user_id=1 AND a.message_id=? AND (? IS NULL OR a.name=?) ORDER BY a.name`,
    )
    .bind(id, name ?? null, name ?? null)
    .all<{ name: string; data: number[] }>();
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
      "Content-Type": name ? "application/octet-stream" : "application/zip",
      "Content-Disposition":
        "attachment; filename*=UTF-8''" +
        encodeURIComponent(name ?? "files.zip"),
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox",
    },
  });
}
