import { sweepFiles } from "./chatFiles";
import { Hono } from "hono";
import { requestId } from "hono/request-id";
import {
  cancelAiChatSend,
  deleteAiChatSession,
  listAiChatSessions,
} from "./aiChat";
import { input } from "./auth";
import { directResponse } from "./chatDirect";
import { Branches } from "./chatSessions/branches";
import { browserSession } from "./chatSessions/browser";
import { createSessionHost } from "./chatSessions/host";
import { Receipts } from "./chatSessions/receipts";
import { submit } from "./chatSessions/reply";
import type { ReplyWriter } from "./chatSessions/business";
import { changeQueue } from "./chatSessions/changeQueue";
import { listRuntimePlugins, setRuntimePluginEnabled } from "./runtimePlugins";
import { HttpError } from "./domain";
import { apiErrorResponse, httpErrorFields, type Env } from "./http";
import type { ChatRun } from "../../shared/chatRuns";
import { logger } from "../../shared/logger";

// One account owns the DSH registry and the authenticated browser peers.
// Reservations include work before agent creation and after the D1 commit.
export class ChatHost {
  private host?: ReturnType<typeof createSessionHost>;
  readonly browsers = new Map<WebSocket, string>();
  // One writer per session, including direct sends, uploads and deletion.
  // A non-null value also carries the request's cancellation and trace.
  readonly writers = new Map<string, ReplyWriter | null>();
  readonly admissions = new Map<string, Promise<ChatRun> | null>();
  readonly forking = new Set<string>();
  readonly branches: Branches;
  readonly receipts: Receipts;

  constructor(
    readonly ctx: DurableObjectState,
    readonly env: Env,
  ) {
    this.branches = new Branches(ctx.storage.sql);
    this.receipts = new Receipts(ctx.storage, env.DB);
    this.receipts.restore(ctx);
  }

  get db() {
    return this.env.DB.withSession("first-primary");
  }
  get now() {
    return new Date(this.env.TEST_NOW || Date.now());
  }

  sessions() {
    return (this.host ??= createSessionHost(
      this.ctx.storage,
      this.env.DB,
      this.env.FILES,
      (session, id) => this.receipts.finished(session, id),
      () => this.now,
      (promise) => {
        if (typeof this.ctx.waitUntil === "function")
          this.ctx.waitUntil(promise);
      },
    ).catch((error) => {
      this.host = undefined;
      throw error;
    }));
  }

  async seen(session: string, id: string) {
    this.receipts.seen(session, id);
    (await this.host)?.notify({ type: "seen", id });
  }

  reserve(session?: string) {
    if (!session) return;
    if (this.writers.has(session))
      throw new HttpError(
        409,
        "此对话正在生成，请等待或停止当前回复",
        "run_active",
      );
    this.writers.set(session, null);
  }

  writer(id: string) {
    for (const writer of this.writers.values())
      if (writer?.id === id) return writer;
  }

  // Local workerd can evict a busy object after 70s without requests.
  async alarm() {
    if ([...this.writers.values()].some(Boolean))
      await this.ctx.storage.setAlarm(Date.now() + 45000);
  }

  fetch(request: Request) {
    return routes.fetch(request, this);
  }
}

type ChatHostVariables = {
  failureContext?: {
    taskId?: string;
    requestId?: string;
    stage?: string;
  };
};
const routes = new Hono<{ Bindings: ChatHost; Variables: ChatHostVariables }>();
const empty = () => new Response(null, { status: 204 });
const missing = () => new HttpError(404, "生成任务不存在", "not_found");

routes.use("*", requestId());
routes.use("*", async (c, next) => {
  await next();
  if (c.res.webSocket) return;
  c.header("X-Request-Id", c.get("requestId"));
});

routes.onError(apiErrorResponse);
routes.notFound(() => {
  throw missing();
});
routes.post("/maintain-files", async (c) => {
  const host = await c.env.sessions();
  await host.uploads.io.maintain();
  return empty();
});
routes.post("/scheduled-send", async (c) => {
  const request = c.req.raw;
  const meta = (await request
    .clone()
    .json()
    .catch(() => null)) as {
    taskId?: unknown;
    stage?: unknown;
    body?: { requestId?: unknown };
  } | null;
  c.set("failureContext", {
    ...(typeof meta?.taskId === "string" && { taskId: meta.taskId }),
    ...(typeof meta?.body?.requestId === "string" && {
      requestId: meta.body.requestId,
    }),
    ...(typeof meta?.stage === "string" && { stage: meta.stage }),
  });
  return directResponse(c.env, request, true, c.get("requestId"));
});
routes.post("/revoke", async (c) => {
  const { tokenHash, keepCurrent } = await c.req.json<{
    tokenHash: string;
    keepCurrent: boolean;
  }>();
  for (const [socket, login] of c.env.browsers)
    if ((login === tokenHash) !== keepCurrent)
      socket.close(1008, "Login revoked");
  return empty();
});

const chat = routes.basePath("/api/chat");
chat.post("/send", (c) =>
  directResponse(c.env, c.req.raw, false, c.get("requestId")),
);
chat.all("/dsh/api/*", async (c) => {
  const host = await c.env.sessions();
  return browserSession(
    host.ctx,
    c.req.raw,
    c.env.env,
    c.env.browsers,
    c.get("requestId"),
  );
});
chat.get("/sessions", async (c) =>
  c.json(
    await listAiChatSessions(
      c.env.db,
      c.req.query("space") ?? null,
      c.req.query("cursor") ?? null,
      c.env.branches.ids(),
      c.req.query("q") ?? null,
    ),
  ),
);
chat.get("/sessions/:id{[a-f0-9]{24}}/branches", async (c) =>
  c.json(
    await c.env.branches.list(c.env.db, c.req.param("id"), c.env.receipts),
  ),
);
chat.post("/sessions/:id{[a-f0-9]{24}}/branches", async (c) => {
  const parent = c.req.param("id");
  const { messageId } = await input(c.req.raw, ["messageId"]);
  const { forking, writers, branches } = c.env;
  if (forking.has(parent) || writers.get(parent) === null)
    throw new HttpError(409, "会话正在更新", "run_active");
  forking.add(parent);
  try {
    return c.json(
      await branches.create(
        c.env.db,
        await c.env.sessions(),
        parent,
        messageId,
        c.env.now.toISOString(),
      ),
    );
  } finally {
    forking.delete(parent);
  }
});
chat.get("/sessions/:id{[a-f0-9]{24}}/originals", async (c) =>
  c.json((await c.env.sessions()).uploads.originals.list(c.req.param("id"))),
);
chat.get(
  "/sessions/:id{[a-f0-9]{24}}/originals/:file{[a-f0-9]{16}}",
  async (c) => {
    const host = await c.env.sessions();
    return host.uploads.originals.download(
      host.ctx,
      c.env.db,
      c.req.param("id"),
      c.req.param("file"),
    );
  },
);
chat.patch("/sessions/:id{[a-f0-9]{24}}", async (c) => {
  const { pinned, title } = await input(c.req.raw, ["pinned", "title"]);
  if (pinned !== undefined && typeof pinned !== "boolean")
    throw new HttpError(400, "置顶状态无效");
  if (title !== undefined && typeof title !== "string")
    throw new HttpError(400, "标题无效");
  if (pinned === undefined && title === undefined)
    throw new HttpError(400, "请提供置顶状态或标题");
  const host = await c.env.sessions();
  if (pinned !== undefined) await host.setPinned(c.req.param("id"), pinned);
  if (title !== undefined) await host.renameTitle(c.req.param("id"), title);
  return empty();
});
chat.delete("/sessions/:id{[a-f0-9]{24}}", async (c) => {
  const session = c.req.param("id");
  const { branches, writers, forking, receipts } = c.env;
  branches.ensureRemovable(session);
  if (writers.has(session) || forking.has(session))
    throw new HttpError(409, "请先停止生成再删除会话", "run_active");
  writers.set(session, null);
  try {
    const host = await c.env.sessions();
    await deleteAiChatSession(c.env.db, session);
    branches.remove(session);
    await host.remove(session);
    receipts.remove(session);
    c.env.ctx.waitUntil(
      Promise.all([
        host.uploads.io.sweep(),
        sweepFiles(c.env.db, c.env.env.FILES),
      ]).catch((error) => {
        logger.warn({
          event: "chat.files_sweep_failed",
          sessionId: session,
          ...httpErrorFields(error),
        });
      }),
    );
    return empty();
  } finally {
    writers.delete(session);
  }
});

chat.post("/runs", async (c) =>
  c.json(await submit(c.env, c.req.raw, c.get("requestId"))),
);
chat.get("/runtime-plugins", async (c) => {
  const host = await c.env.sessions();
  return c.json(listRuntimePlugins(host.ctx, host.runtimePlugins));
});
chat.patch("/runtime-plugins", async (c) => {
  const host = await c.env.sessions();
  const body = await c.req.json().catch(() => null);
  return c.json(
    await setRuntimePluginEnabled(
      host.ctx,
      host.runtimePlugins,
      c.env.db,
      c.env.now.toISOString(),
      body,
    ),
  );
});
chat.on(
  ["POST", "DELETE"],
  [
    "/runs/queue/:id{[a-f0-9]{24}}",
    "/runs/queue/:id{[a-f0-9]{24}}/:item{resume|[a-f0-9]{32}}",
  ],
  async (c) =>
    c.json(
      await changeQueue(
        c.env,
        c.req.raw,
        c.req.param("id"),
        c.req.param("item"),
      ),
    ),
);
chat.get("/runs", async (c) => {
  const session = c.req.query("session");
  return c.json(
    session
      ? await c.env.receipts.history(session)
      : await c.env.receipts.list(c.env.branches.ids()),
  );
});
chat.get("/runs/:id{[a-f0-9]{32}}", async (c) => {
  const id = c.req.param("id");
  const writer = c.env.writer(id);
  if (writer && c.env.receipts.latest(writer.sessionId)?.state === "running")
    return c.json(writer.snapshot(c.req.query("trace") !== undefined));
  const receipt = await c.env.receipts.read(id);
  if (!receipt) throw missing();
  return c.json({ ...receipt, ...(c.env.writer(id) && { settling: true }) });
});
chat.post("/runs/:id{[a-f0-9]{32}}/seen", async (c) => {
  const id = c.req.param("id");
  const job = await c.env.receipts.read(id);
  if (!job) throw missing();
  await c.env.seen(job.session.id, id);
  return empty();
});
chat.delete("/runs/:id{[a-f0-9]{32}}", async (c) => {
  const id = c.req.param("id");
  const receipt = await c.env.receipts.read(id);
  const job = c.env.writer(id);
  if (!receipt) throw missing();
  if (receipt.state === "complete")
    throw new HttpError(409, "回复已生成", "already_completed");
  if (job && !job.controller.signal.aborted) {
    await cancelAiChatSend(c.env.db, id, c.env.now);
    job.controller.abort();
  }
  return empty();
});
