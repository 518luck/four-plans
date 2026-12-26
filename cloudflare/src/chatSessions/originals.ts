import type { Context } from "@deepseek-ai/cordis";
import type { FileAttachmentRef } from "@deepseek-ai/dsh-attachment";
import { input } from "../auth";
import { bad, HttpError } from "../domain";
import {
  maxAttachments,
  maxAttachmentBytes,
  maxMediaLength,
} from "../../../shared/chatAttachments.mjs";

export const messageLimit = 64 * 1024 + 6 * maxAttachmentBytes + maxMediaLength;

// A JSON manifest followed by Files in the same order. The original is never
// base64-expanded. Keep the browser request open until all streams are admitted.
async function splitUpload(request: Request) {
  if (request.headers.get("Content-Type") !== "application/vnd.four-plans.chat")
    return { manifest: request };
  const [size, ...sizes] = (request.headers.get("X-Chat-Sizes") ?? "")
    .split(",")
    .map(Number);
  if (
    !request.body ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > messageLimit ||
    !sizes.length ||
    sizes.length > maxAttachments ||
    sizes.some((n) => !Number.isSafeInteger(n) || n < 0 || n > 20 * 1024 * 1024)
  )
    return bad("原始附件大小无效");
  const reader = request.body.getReader();
  let rest: Uint8Array = new Uint8Array();
  async function* take(remaining: number) {
    while (remaining) {
      if (!rest.length) {
        const item = await reader.read();
        if (item.done) throw new HttpError(400, "附件传输不完整");
        rest = item.value;
      }
      const chunk = rest.subarray(0, remaining);
      remaining -= chunk.length;
      rest = rest.subarray(chunk.length);
      yield chunk;
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for await (const chunk of take(size)) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const manifest = new Request(request.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: bytes,
  });
  return {
    manifest,
    streams: sizes.map((n) => (n ? take(n) : undefined)),
    async finish() {
      if (rest.length || !(await reader.read()).done) bad("原始附件长度不符");
    },
  };
}

export async function chatUpload(request: Request, fields: string[] = []) {
  const upload = await splitUpload(request);
  const body = await input(
    upload.manifest,
    ["requestId", "content", "attachments", "reasoningEffort", ...fields],
    messageLimit,
  );
  if (
    upload.streams &&
    (!Array.isArray(body.attachments) ||
      body.attachments.length !== upload.streams.length)
  )
    bad("原始附件与清单不匹配");
  return {
    body,
    signal: request.signal,
    streams: upload.streams,
    finish: upload.finish,
  };
}

export type ChatUpload = Awaited<ReturnType<typeof chatUpload>>;

export class Originals {
  constructor(private sql: SqlStorage) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS chat_originals(session TEXT,path TEXT,ref TEXT NOT NULL,PRIMARY KEY(session,path)) WITHOUT ROWID",
    );
  }
  link(session: string, path: string, file: FileAttachmentRef) {
    this.sql.exec(
      "INSERT INTO chat_originals VALUES(?,?,?)",
      session,
      path,
      JSON.stringify(file),
    );
    this.sql.exec(
      "INSERT OR IGNORE INTO dsh_attachment_refs VALUES(?,?)",
      session,
      file.attachmentId,
    );
  }
  remove(session: string) {
    this.sql.exec("DELETE FROM chat_originals WHERE session=?", session);
  }
  list(session: string) {
    return this.sql
      .exec<{ path: string }>(
        "SELECT path FROM chat_originals WHERE session=?",
        session,
      )
      .toArray()
      .map((r) => r.path);
  }
  async download(
    ctx: Context,
    db: D1DatabaseSession,
    session: string,
    path: string,
  ) {
    const row = this.sql
      .exec<{ ref: string }>(
        "SELECT ref FROM chat_originals WHERE session=? AND path=?",
        session,
        path,
      )
      .toArray()[0];
    if (
      !row ||
      !(await db
        .prepare(
          "SELECT 1 FROM ai_chat_attachments a JOIN ai_chat_messages m ON m.id=a.message_id JOIN ai_chat_sessions s ON s.id=m.session_id WHERE a.path=? AND s.id=? AND s.user_id=1",
        )
        .bind(path, session)
        .first())
    )
      throw new HttpError(404, "原始附件不存在", "not_found");
    const ref = JSON.parse(row.ref) as FileAttachmentRef;
    const iterator = ctx.attachments
      .readFileStream(ref)
      [Symbol.asyncIterator]();
    return new Response(
      new ReadableStream({
        async pull(controller) {
          const item = await iterator.next();
          if (item.done) controller.close();
          else controller.enqueue(item.value);
        },
        async cancel() {
          await iterator.return?.();
        },
      }),
      {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition":
            "attachment; filename*=UTF-8''" + encodeURIComponent(ref.name),
          "Content-Security-Policy": "sandbox",
          "Cache-Control": "private, no-store",
        },
      },
    );
  }
}
