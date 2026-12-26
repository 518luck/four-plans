import {
  directInput,
  chatResponseFormat,
  streamAiChatSend,
} from "./chatDirect";
import { Branches } from "./chatSessions/branches";
import { browserSession } from "./chatSessions/browser";
import { prepareTurn, type ChatTurn } from "./chatSessions/turn";
import { runSession, type ExecuteTurn } from "./chatSessions/business";
import { createSessionHost, type OpenSession } from "./chatSessions/host";
import {
  queueItems,
  queuedFiles,
  queuedInput,
  readQueue,
  appendQueue,
  editQueue,
  type InboxItem,
} from "./chatSessions/queue";
import type { Agent } from "@deepseek-ai/dsh-agent";
import { SessionId } from "@deepseek-ai/dsh-session";
import {
  cancelAiChatSend,
  deleteAiChatSession,
  listAiChatSessions,
  sendAiChatMessage,
} from "./aiChat";
import { input, cookieToken } from "./auth";
import { apiError, type Env } from "./http";
import { bad, HttpError } from "./domain";
import { chatUpload, type ChatUpload } from "./chatSessions/originals";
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
  queueWrites = new Set<Promise<unknown>>();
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
  private host?: ReturnType<typeof createSessionHost>;

  private sessions() {
    return (this.host ??= createSessionHost(
      this.ctx.storage,
      this.env.DB,
      (sessionId, requestId) => {
        const row = this.row(requestId);
        if (!row) return false;
        const info = readInfo(row);
        return (
          info.id === requestId &&
          info.session.id === sessionId &&
          ["complete", "failed", "interrupted"].includes(info.state)
        );
      },
    ).catch((error) => {
      this.host = undefined;
      throw error;
    }));
  }

  private branches: Branches;
  private forking = new Set<string>();
  private browsers = new Map<WebSocket, string>();
  private live = new Map<string, LiveReply>();
  private starting = new Map<string, Promise<ChatRun>>();
  private busy = new Set<string>();

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    this.sql = ctx.storage.sql;
    this.branches = new Branches(this.sql);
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
              : {
                  ...JSON.parse(row.partial),
                  error: "后台任务中断，生成未完成",
                },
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

  private latestRun(session: string) {
    return this.sql
      .exec<Stored>(
        "SELECT * FROM runs WHERE session=? ORDER BY rowid DESC LIMIT 1",
        session,
      )
      .toArray()[0];
  }

  private directIds = new Set<string>();
  private reserve(id?: string, sessionId?: string) {
    if (
      id &&
      (this.directIds.has(id) || this.starting.has(id) || this.live.has(id))
    )
      throw new HttpError(409, "此请求正在生成", "run_active");
    if (sessionId && this.busy.has(sessionId))
      throw new HttpError(
        409,
        "此对话正在生成，请等待或停止当前回复",
        "run_active",
      );
    if (sessionId) this.busy.add(sessionId);
  }

  private async direct(request: Request, scheduled: boolean) {
    const db = this.env.DB.withSession("first-primary");
    const now = new Date(this.env.TEST_NOW || Date.now());
    const { body, scheduledTask } = scheduled
      ? await request.json<{
          body: Record<string, unknown>;
          scheduledTask: string;
        }>()
      : { body: await directInput(request), scheduledTask: undefined };
    let session =
      typeof body.sessionId === "string" ? body.sessionId : undefined;
    const id = typeof body.requestId === "string" ? body.requestId : undefined;
    if (session && this.branches.child(session))
      throw new HttpError(409, "侧边聊天请通过后台任务发送", "side_chat");
    const format = chatResponseFormat(request.headers.get("Accept") ?? "");
    this.reserve(id, session);
    if (id) this.directIds.add(id);
    const release = () => {
      if (id) this.directIds.delete(id);
      if (session) this.busy.delete(session);
    };
    const database = this.env.DB;
    const source =
      scheduledTask !== undefined
        ? { scheduledTask, database }
        : {
            sessionToken: cookieToken(request),
            sandbox: this.env.SKILL_SANDBOX,
            database,
            reserveDaily: (today: string) => {
              if (session === today) return;
              this.reserve(undefined, today);
              if (session) this.busy.delete(session);
              session = today;
            },
          };
    if (!scheduled && format !== "json")
      return streamAiChatSend(
        db,
        body,
        now,
        source,
        request,
        format === "trajectory",
        release,
        this.ctx,
      );
    try {
      return Response.json(
        await sendAiChatMessage(db, body, now, source, request.signal),
      );
    } finally {
      release();
    }
  }

  private async start(request: Request) {
    const upload = await chatUpload(request, [
      "sessionId",
      "space",
      "persona",
      "providerId",
      "model",
      "includeContext",
    ]);
    return this.launch(upload.body, cookieToken(request), upload);
  }

  private async launch(
    body: Record<string, unknown> & { queued?: InboxItem },
    sessionToken: string,
    upload?: ChatUpload,
  ): Promise<ChatRun> {
    const { requestId: id } = body;
    if (
      typeof id !== "string" ||
      !/^[a-f0-9]{32}$/.test(id) ||
      body.space !== "chat"
    )
      throw new HttpError(400, "普通聊天请求无效");
    const pending = this.starting.get(id);
    if (pending) return pending;
    const row = this.row(id);
    if (row) return readInfo(row);
    const sessionId = body.sessionId;
    if (
      sessionId !== undefined &&
      (typeof sessionId !== "string" || !/^[a-f0-9]{24}$/.test(sessionId))
    )
      throw new HttpError(400, "会话编号无效");
    this.reserve(id, sessionId);
    const admission = Promise.withResolvers<ChatRun>();
    this.starting.set(id, admission.promise);
    const session: { open?: OpenSession; id?: string } = { id: sessionId };
    const work = runSession(
      (input, execute) =>
        this.prepare(
          session,
          input ?? body,
          sessionToken,
          execute,
          input ? undefined : { ...admission, upload },
        ),
      async () => {
        try {
          await session.open?.close();
        } catch {
          console.warn("DSH 会话刷新失败", id);
        } finally {
          if (session.id) this.busy.delete(session.id);
        }
      },
    );
    this.ctx.waitUntil(work);
    // A retry during the following turn must see the persisted run state.
    return admission.promise.finally(() => this.starting.delete(id));
  }

  private prepare(
    session: { open?: OpenSession; id?: string },
    body: Record<string, unknown> & { queued?: InboxItem },
    sessionToken: string,
    execute: ExecuteTurn,
    admission?: PromiseWithResolvers<ChatRun> & { upload?: ChatUpload },
  ) {
    const { queued } = body;
    const upload = admission?.upload;
    const id = body.requestId as string;
    const sessionId = session.id;
    const controller = new AbortController();
    const startedAt = Date.now();
    let live: LiveReply | undefined;
    let turn: ChatTurn | undefined;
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
    const finish = (event: RunEvent) => {
      if (!live) return;
      live.publish(event);
      this.live.delete(id);
      live.close();
      if (this.env.LOCAL_CHAT_KEEPALIVE && !this.live.size)
        this.ctx.waitUntil(this.ctx.storage.deleteAlarm());
    };
    const db = this.env.DB.withSession("first-primary");
    const saved = sendAiChatMessage(
      db,
      body,
      new Date(this.env.TEST_NOW || startedAt),
      {
        database: this.env.DB,
        sessionToken,
        sandbox: this.env.SKILL_SANDBOX,
        queuedFiles: queued?.queuedFiles
          ? this.sessions().then(({ ctx }) => queuedFiles(ctx, queued))
          : undefined,
        side: !!sessionId && this.branches.child(sessionId),
        onStart: async (
          summary,
          { content, prompt, files, settings, providers, discussionOnly },
        ) => {
          const info: ChatRun = {
            id,
            session: summary,
            startedAt,
            state: "running",
            unread: false,
          };
          session.id = summary.id;
          this.busy.add(summary.id);
          const admit = () => {
            live = new LiveReply(controller, info, content, !!files.length);
            this.live.set(id, live);
            if (this.env.LOCAL_CHAT_KEEPALIVE && this.live.size === 1)
              this.ctx.waitUntil(this.alarm());
            checkpoint();
            admission?.resolve({ ...info });
          };
          if (upload?.streams)
            files.forEach((file, index) => {
              file.originalStream = upload.streams?.[index];
            });
          try {
            const host = await this.sessions();
            await host.refreshProviders(
              providers,
              [...this.live.values()]
                .map((run) => run.info.session)
                .concat(summary),
            );
            host.refreshDefaults(settings);
            session.open ??= await host.openSession(summary, controller.signal);
            turn = await prepareTurn(
              session.open,
              files,
              id,
              prompt,
              controller,
              discussionOnly,
              execute,
              queued,
            );
            if (upload?.finish) await upload.finish();
            admit();
            return turn;
          } catch (error) {
            if (upload?.streams || queued || error instanceof HttpError)
              throw error;
            admit();
            // Admission has not dispatched a model. Run a transient Agent if the log is unavailable.
            console.warn("DSH 会话记录启动失败", id);
          }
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
          return {
            ok: true,
            publish: (next?: ChatRun) => finish({ type: "done", result, next }),
          };
        },
        (cause) => {
          const error = apiError(cause);
          if (live) {
            live.info.state = error.status === 499 ? "interrupted" : "failed";
            this.save(live.info, { ...live.partial(), error: error.message });
          }
          return {
            ok: false,
            publish: () => {
              admission?.reject(error);
              finish({
                type: "error",
                status: error.status,
                error: error.message,
                code: error.code,
              });
            },
          };
        },
      )
      .finally(async () => {
        if (live) await Promise.allSettled(live.queueWrites);
        turn?.finish();
      });
    return { saved, info: () => live && { ...live.info } };
  }

  private async queue(request: Request, session: string, item?: string) {
    const { method } = request;
    if (this.branches.child(session)) throw missing();
    const resume = method === "POST" && item === "resume";
    const list = method === "GET" && !item;
    if (!list && method !== "POST" && !(method === "DELETE" && item))
      throw missing();
    const row = this.latestRun(session);
    if (!row && list) return [];
    if (!row) throw missing();
    const latest = readInfo(row);
    const host = await this.sessions();
    if (list || resume) {
      // Admission precedes the first step, when DSH claims the selected input.
      const messages = (await readQueue(host.ctx, session)).filter(
        (m) => m.id !== latest.id,
      );
      if (list) return queueItems(messages, session);
      const next = messages[0] && queuedInput(messages[0], session);
      if (!next) throw missing();
      return this.launch(next, cookieToken(request));
    }
    if (item === latest.id)
      throw new HttpError(409, "消息已不在队列中", "queue_changed");
    const update = async (agent: Agent) => {
      if (item) {
        const body =
          method === "POST" ? await input(request, ["content"]) : null;
        editQueue(agent, item, body);
      } else {
        const upload = await chatUpload(request);
        const id = upload.body.requestId;
        if (typeof id === "string" && this.row(id))
          throw new HttpError(409, "此请求已受理", "run_active");
        await appendQueue(host, agent, upload);
      }
      await host.ctx.sessions.flush(agent.session);
      if (item && method === "DELETE") {
        host.ctx.fileUploads.retirePrompt(agent, item);
        host.uploads.io.removeQueue(session, item);
      }
      return queueItems(agent.inbox.nextTurn, session).filter(
        (m) => m.id !== latest.id,
      );
    };
    const agent = host.ctx.agents.get(SessionId(session));
    const live = this.live.get(latest.id);
    if (live?.info.state === "running" && agent) {
      const write = update(agent);
      live.queueWrites.add(write);
      try {
        return await write;
      } finally {
        live.queueWrites.delete(write);
      }
    }
    // An idle queue is parked after a stop or error. Only "resume" can wake it.
    this.reserve(undefined, session);
    try {
      const open = await host.openSession(latest.session);
      try {
        if (!open.agent.inbox.nextTurn.length)
          throw new HttpError(
            409,
            "当前回复已结束，请直接发送",
            "queue_changed",
          );
        return await update(open.agent);
      } finally {
        await open.close();
      }
    } finally {
      this.busy.delete(session);
    }
  }

  async fetch(request: Request) {
    try {
      const url = new URL(request.url);
      if (
        request.method === "POST" &&
        (url.pathname === "/scheduled-send" ||
          url.pathname === "/api/chat/send")
      )
        return await this.direct(request, url.pathname === "/scheduled-send");
      if (url.pathname === "/revoke" && request.method === "POST") {
        const { tokenHash, keepCurrent } = await request.json<{
          tokenHash: string;
          keepCurrent: boolean;
        }>();
        for (const [socket, login] of this.browsers)
          if ((login === tokenHash) !== keepCurrent)
            socket.close(1008, "Login revoked");
        return empty();
      }
      const path = url.pathname.slice("/api/chat/".length);
      const method = request.method;
      if (path.startsWith("dsh/api/"))
        return await browserSession(
          (await this.sessions()).ctx,
          request,
          this.env,
          this.browsers,
        );
      const db = this.env.DB.withSession("first-primary");
      if (path === "sessions" && method === "GET")
        return Response.json(
          await listAiChatSessions(
            db,
            url.searchParams.get("space"),
            url.searchParams.get("cursor"),
            this.branches.ids(),
          ),
        );
      const branch = /^sessions\/([a-f0-9]{24})\/branches$/.exec(path);
      if (branch) {
        const parent = branch[1];
        if (method === "GET")
          return Response.json(await this.branches.list(db, parent));
        const { messageId } = await input(request, ["messageId"]);
        if (
          this.forking.has(parent) ||
          (this.busy.has(parent) &&
            ![...this.live.values()].some(
              (job) => job.info.session.id === parent,
            ))
        )
          throw new HttpError(409, "会话正在更新", "run_active");
        this.forking.add(parent);
        try {
          return Response.json(
            await this.branches.create(
              db,
              await this.sessions(),
              parent,
              messageId,
              new Date(this.env.TEST_NOW || Date.now()).toISOString(),
            ),
          );
        } finally {
          this.forking.delete(parent);
        }
      }
      const original =
        /^sessions\/([a-f0-9]{24})\/originals(?:\/([a-f0-9]{16}))?$/.exec(path);
      if (original && method === "GET") {
        const host = await this.sessions();
        return original[2]
          ? await host.uploads.originals.download(
              host.ctx,
              db,
              original[1],
              original[2],
            )
          : Response.json(host.uploads.originals.list(original[1]));
      }
      if (method === "PATCH" && path.startsWith("sessions/")) {
        const { pinned } = await input(request, ["pinned"]);
        if (typeof pinned !== "boolean")
          throw new HttpError(400, "置顶状态无效");
        const host = await this.sessions();
        await host.setPinned(path.slice("sessions/".length), pinned);
        return empty();
      }
      if (method === "DELETE" && path.startsWith("sessions/")) {
        const session = path.slice("sessions/".length);
        this.branches.ensureRemovable(session);
        if (this.busy.has(session) || this.forking.has(session))
          throw new HttpError(409, "请先停止生成再删除会话", "run_active");
        this.busy.add(session);
        try {
          const host = await this.sessions();
          await deleteAiChatSession(db, session);
          this.branches.remove(session);
          await host.remove(session);
          this.sql.exec("DELETE FROM runs WHERE session=?", session);
          return empty();
        } finally {
          this.busy.delete(session);
        }
      }
      const queue =
        /^runs\/queue\/([a-f0-9]{24})(?:\/(resume|[a-f0-9]{32}))?$/.exec(path);
      if (queue)
        return Response.json(await this.queue(request, queue[1], queue[2]));
      if (path === "runs" && method === "POST")
        return Response.json(await this.start(request));
      if (path === "runs" && method === "GET") {
        const session = url.searchParams.get("session");
        if (session) {
          const row = this.latestRun(session);
          if (!row) return Response.json(null);
          const latest = readProgress(row);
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
          SELECT MAX(rowid) FROM runs WHERE (state='running' OR unread=1) AND session NOT IN (SELECT id FROM chat_branches) GROUP BY session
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
