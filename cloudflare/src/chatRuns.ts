import {
  cancelAiChatSend,
  deleteAiChatSession,
  sendAiChatMessage,
} from "./aiChat";
import { input, cookieToken } from "./auth";
import { apiError, type Env } from "./http";
import { bad, HttpError } from "./domain";
import {
  maxAttachmentBytes,
  maxMediaLength,
} from "../../shared/chatAttachments.mjs";
import {
  replyThinking,
  replyToolCalls,
  type TraceRecord,
} from "../../shared/trajectory";
import type { ChatProgress, ChatRun, RunEvent } from "../../shared/chatRuns";

type Stored = { info: string; partial: string; unread: number };
const encoder = new TextEncoder();
const line = (event: RunEvent) => encoder.encode(JSON.stringify(event) + "\n");
const ndjson = { "Content-Type": "application/x-ndjson" };
const empty = () => new Response(null, { status: 204 });
const missing = () => new HttpError(404, "生成任务不存在", "not_found");

// The cursor counts whole frames, including text deltas. Replaying the prefix
// and registering a listener are synchronous, so no event can fall in between.
class LiveReply {
  events: Uint8Array[] = [];
  listeners = new Set<ReadableStreamDefaultController<Uint8Array>>();
  records = new Map<string, TraceRecord>();
  text = "";
  lastSaved = 0;

  constructor(
    public controller: AbortController,
    public info: ChatRun,
    private content: string,
    private hadFiles: boolean,
  ) {}

  partial() {
    const trace = { records: [...this.records.values()] };
    return {
      content: this.content,
      hadFiles: this.hadFiles,
      reply: this.text.trim(),
      thinking: replyThinking(trace, true),
      toolCalls: replyToolCalls(trace),
    };
  }

  publish(event: RunEvent) {
    if (event.type === "delta") this.text += event.text;
    if (event.type === "trajectory") {
      if ("record" in event)
        this.records.set(event.record.id, { ...event.record });
      else {
        const record = this.records.get(event.id);
        if (record)
          record.thinking = (record.thinking ?? "") + event.thinkingDelta;
      }
    }
    const frame = line(event);
    this.events.push(frame);
    for (const listener of this.listeners) {
      try {
        listener.enqueue(frame);
      } catch {
        this.listeners.delete(listener);
      }
    }
  }

  subscribe(after: number, signal: AbortSignal, checkpoint: () => void) {
    if (!Number.isSafeInteger(after) || after < 0 || after > this.events.length)
      bad("无效的回复位置");
    let listener: ReadableStreamDefaultController<Uint8Array>;
    const leave = () => {
      if (this.listeners.delete(listener) && !this.listeners.size) checkpoint();
    };
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        listener = controller;
        for (let i = after; i < this.events.length; i++)
          controller.enqueue(this.events[i]);
        this.listeners.add(controller);
        signal.addEventListener("abort", leave, { once: true });
      },
      cancel: leave,
    });
    return new Response(stream, { headers: ndjson });
  }

  close() {
    for (const listener of this.listeners) listener.close();
    this.listeners.clear();
  }
}

function readInfo(row: Stored): ChatRun {
  return { ...JSON.parse(row.info), unread: !!row.unread };
}
function readProgress(row: Stored): ChatProgress {
  const info = readInfo(row);
  const progress: ChatProgress = { ...info, ...JSON.parse(row.partial) };
  if (info.state !== "running") {
    progress.toolCalls?.forEach((call) => {
      if (call.state === "running") call.state = "interrupted";
    });
    progress.thinking?.forEach((thought) => delete thought.active);
  }
  return progress;
}

export class ChatRuns {
  private sql: SqlStorage;
  private live = new Map<string, LiveReply>();
  private starting = new Map<string, Promise<ChatRun>>();
  private busy = new Set<string>();

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS runs(
      id TEXT PRIMARY KEY, session TEXT NOT NULL, state TEXT NOT NULL,
      info TEXT NOT NULL, partial TEXT NOT NULL, unread INTEGER NOT NULL
    ); CREATE INDEX IF NOT EXISTS by_session ON runs(session);
    CREATE INDEX IF NOT EXISTS active ON runs(state,unread);`);
    // A new object cannot continue an old provider invocation. Check the D1
    // commit marker before declaring an interrupted turn. Never run tools twice.
    const abandoned = this.sql
      .exec<Stored>("SELECT * FROM runs WHERE state='running'")
      .toArray();
    if (abandoned.length)
      ctx.blockConcurrencyWhile(async () => {
        for (const row of abandoned) {
          const info = readInfo(row);
          const saved = await env.DB.prepare(
            "SELECT 1 FROM ai_chat_messages WHERE id=? AND session_id=?",
          )
            .bind(info.id, info.session.id)
            .first();
          info.state = saved ? "complete" : "interrupted";
          this.save(
            info,
            saved
              ? {}
              : { ...JSON.parse(row.partial), error: "后台任务中断，生成未完成" },
          );
        }
      });
  }

  // Local workerd can evict an object with waitUntil work after 70s without
  // requests. One alarm per object keeps it active even with no browsers open.
  async alarm() {
    if (this.live.size) await this.ctx.storage.setAlarm(Date.now() + 45_000);
  }

  private save(info: ChatRun, partial: object) {
    this.sql.exec(
      `INSERT INTO runs(id,session,state,info,partial,unread) VALUES (?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET state=excluded.state,info=excluded.info,partial=excluded.partial,unread=excluded.unread`,
      info.id,
      info.session.id,
      info.state,
      JSON.stringify(info),
      JSON.stringify(partial),
      info.state === "running" ? 0 : 1,
    );
  }

  private row(id: string) {
    return this.sql
      .exec<Stored>("SELECT * FROM runs WHERE id=?", id)
      .toArray()[0];
  }

  private async start(request: Request) {
    const body = await input(
      request,
      [
        "requestId",
        "sessionId",
        "space",
        "content",
        "persona",
        "attachments",
        "providerId",
        "model",
        "includeContext",
        "reasoningEffort",
      ],
      64 * 1024 + 6 * maxAttachmentBytes + maxMediaLength,
    );
    const id = body.requestId;
    if (
      typeof id !== "string" ||
      !/^[a-f0-9]{32}$/.test(id) ||
      body.space !== "chat"
    )
      throw new HttpError(400, "普通聊天请求无效");
    const row = this.row(id);
    if (row) return readInfo(row);
    const pending = this.starting.get(id);
    if (pending) return pending;
    const sessionId = body.sessionId;
    if (
      sessionId !== undefined &&
      (typeof sessionId !== "string" || !/^[a-f0-9]{24}$/.test(sessionId))
    )
      throw new HttpError(400, "会话编号无效");
    if (sessionId && this.busy.has(sessionId))
      throw new HttpError(
        409,
        "此对话正在生成，请等待或停止当前回复",
        "run_active",
      );
    if (sessionId) this.busy.add(sessionId);
    let accept!: (info: ChatRun) => void;
    let reject!: (cause: unknown) => void;
    const ready = new Promise<ChatRun>((resolve, fail) => {
      accept = resolve;
      reject = fail;
    });
    this.starting.set(id, ready);
    const controller = new AbortController();
    const startedAt = Date.now();
    let live: LiveReply | undefined;
    const checkpoint = () => {
      if (live && live.info.state === "running") {
        this.save(live.info, live.partial());
        live.lastSaved = Date.now();
      }
    };
    const publish = (event: RunEvent) => {
      if (!live) return;
      live.publish(event);
      if (
        Date.now() - live.lastSaved > 3000 ||
        (event.type === "trajectory" &&
          "record" in event &&
          event.record.kind === "tool")
      )
        checkpoint();
    };
    const work = sendAiChatMessage(
      this.env.DB.withSession("first-primary"),
      body,
      new Date(this.env.TEST_NOW || startedAt),
      {
        sessionToken: cookieToken(request),
        sandbox: this.env.SKILL_SANDBOX,
        onStart: (session, content) => {
          const info: ChatRun = {
            id,
            session,
            startedAt,
            state: "running",
            unread: false,
          };
          live = new LiveReply(
            controller,
            info,
            content,
            Array.isArray(body.attachments) && !!body.attachments.length,
          );
          this.live.set(id, live);
          if (this.env.LOCAL_CHAT_KEEPALIVE && this.live.size === 1)
            this.ctx.waitUntil(this.alarm());
          this.busy.add(session.id);
          checkpoint();
          accept({ ...info });
        },
      },
      controller.signal,
      (text) => publish({ type: "delta", text }),
      publish,
    )
      .then(
        (result) => {
          if (!live) throw new Error("未创建普通聊天任务");
          live.info.state = "complete";
          live.info.session = result.session;
          this.save(live.info, {});
          live.publish({ type: "done", result });
        },
        (cause) => {
          const error = apiError(cause);
          if (!live) return reject(error);
          live.info.state = error.status === 499 ? "interrupted" : "failed";
          this.save(live.info, { ...live.partial(), error: error.message });
          live.publish({
            type: "error",
            status: error.status,
            error: error.message,
            code: error.code,
          });
        },
      )
      .finally(() => {
        this.starting.delete(id);
        this.live.delete(id);
        if (sessionId) this.busy.delete(sessionId);
        if (live) {
          this.busy.delete(live.info.session.id);
          live.close();
          if (this.env.LOCAL_CHAT_KEEPALIVE && !this.live.size)
            this.ctx.waitUntil(this.ctx.storage.deleteAlarm());
        }
      });
    this.ctx.waitUntil(work);
    return ready;
  }

  async fetch(request: Request) {
    try {
      const url = new URL(request.url);
      const path = url.pathname.slice("/api/chat/".length);
      const method = request.method;
      const db = this.env.DB.withSession("first-primary");
      if (method === "DELETE" && path.startsWith("sessions/")) {
        const session = path.slice("sessions/".length);
        if (this.busy.has(session))
          throw new HttpError(409, "请先停止生成再删除会话", "run_active");
        this.busy.add(session);
        try {
          await deleteAiChatSession(db, session);
          this.sql.exec("DELETE FROM runs WHERE session=?", session);
          return empty();
        } finally {
          this.busy.delete(session);
        }
      }
      if (path === "runs" && method === "POST")
        return Response.json(await this.start(request));
      if (path === "runs" && method === "GET") {
        const session = url.searchParams.get("session");
        if (session) {
          const rows = this.sql
            .exec<Stored>(
              "SELECT * FROM runs WHERE session=? ORDER BY rowid DESC LIMIT 1",
              session,
            )
            .toArray();
          if (!rows.length) return Response.json(null);
          const latest = readProgress(rows[0]);
          const prior = this.sql
            .exec<Stored>(
              "SELECT * FROM runs WHERE session=? AND state IN ('failed','interrupted') AND id<>? ORDER BY rowid",
              session,
              latest.id,
            )
            .toArray();
          return Response.json({ ...latest, prior: prior.map(readProgress) });
        }
        const rows = this.sql
          .exec<Stored>(
            `SELECT info,unread FROM runs WHERE rowid IN (
          SELECT MAX(rowid) FROM runs WHERE state='running' OR unread=1 GROUP BY session
        ) ORDER BY rowid DESC`,
          )
          .toArray();
        return Response.json(rows.map(readInfo));
      }
      const match = /^runs\/([a-f0-9]{32})(?:\/(stream|seen))?$/.exec(path);
      if (!match) throw missing();
      const [, id, action] = match;
      const row = this.row(id);
      if (!row) throw missing();
      const job = this.live.get(id);
      if (method === "GET" && !action) return Response.json(readProgress(row));
      if (action === "seen" && method === "POST") {
        this.sql.exec(
          "UPDATE runs SET unread=0 WHERE session=? AND rowid <= (SELECT rowid FROM runs WHERE id=?) AND state!='running'",
          readInfo(row).session.id,
          id,
        );
        return empty();
      }
      if (action === "stream" && method === "GET") {
        if (job)
          return job.subscribe(
            Number(url.searchParams.get("after")),
            request.signal,
            () => {
              if (job.info.state === "running")
                this.save(job.info, job.partial());
            },
          );
        const info = readInfo(row);
        return new Response(
          line(
            info.state === "complete"
              ? { type: "saved" }
              : { type: "partial", progress: readProgress(row) },
          ),
          { headers: ndjson },
        );
      }
      if (!action && method === "DELETE") {
        if (readInfo(row).state === "complete")
          throw new HttpError(409, "回复已生成", "already_completed");
        if (job && !job.controller.signal.aborted) {
          await cancelAiChatSend(
            db,
            id,
            new Date(this.env.TEST_NOW || Date.now()),
          );
          job.controller.abort();
        }
        return empty();
      }
      throw missing();
    } catch (cause) {
      const error = apiError(cause);
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
  }
}
