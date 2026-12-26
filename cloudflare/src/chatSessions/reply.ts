import { cookieToken } from "../auth";
import { apiError } from "../http";
import { HttpError } from "../domain";
import type { ChatHost } from "../chatHost";
import { sendAiChatMessage } from "../aiChat";
import {
  replyThinking,
  replyToolCalls,
  type TraceRun,
} from "../../../shared/trajectory";
import type { ChatRun, RunEffects } from "../../../shared/chatRuns";
import { prepareTurn, type ChatTurn } from "./turn";
import { runSession, type ExecuteTurn } from "./business";
import { queuedFiles, type InboxItem } from "./queue";
import { chatUpload, type ChatUpload } from "./originals";
import type { createSessionHost, OpenSession } from "./host";

// Keep only the running business operation. The existing trajectory owns
// its records. The Session Controller owns transient text and replay.
export class ActiveReply {
  queueWrites = new Set<Promise<unknown>>();
  lastSaved = 0;
  seq = 0;
  constructor(
    public controller: AbortController,
    public info: ChatRun,
    private content: string,
    private hadFiles: boolean,
    public trace: TraceRun,
  ) {}

  partial() {
    return {
      content: this.content,
      hadFiles: this.hadFiles,
      reply: this.trace.records
        .filter((r) => r.kind === "message")
        .map((r) => r.text)
        .join("")
        .trim(),
      thinking: replyThinking(this.trace, true),
      toolCalls: replyToolCalls(this.trace),
    };
  }
}

export async function submit(account: ChatHost, request: Request) {
  const upload = await chatUpload(request, [
    "sessionId",
    "space",
    "persona",
    "providerId",
    "model",
    "includeContext",
  ]);
  return admit(account, upload.body, cookieToken(request), upload);
}

export async function admit(
  account: ChatHost,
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
  const previous = account.admissions.get(id);
  if (previous === null)
    throw new HttpError(409, "此请求正在生成", "run_active");
  if (previous) return previous;
  const active = account.active.get(id);
  if (active) return { ...active.info };

  const accepting = accept(id);
  account.admissions.set(id, accepting);
  try {
    return await accepting;
  } finally {
    account.admissions.delete(id);
  }

  async function accept(id: string) {
    const existing = await account.receipts.read(id);
    if (existing) return existing;
    const sessionId = body.sessionId;
    if (
      sessionId !== undefined &&
      (typeof sessionId !== "string" || !/^[a-f0-9]{24}$/.test(sessionId))
    )
      throw new HttpError(400, "会话编号无效");
    account.reserve(sessionId);
    const admission = Promise.withResolvers<ChatRun>();

    const session: { open?: OpenSession; id?: string } = { id: sessionId };
    const work = runSession(
      (input, execute) =>
        prepareReply(
          account,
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
          if (session.id) account.busy.delete(session.id);
        }
      },
    );
    account.ctx.waitUntil(work);
    return admission.promise;
  }
}

function prepareReply(
  account: ChatHost,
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
  let live: ActiveReply | undefined;
  let turn: ChatTurn | undefined;
  const checkpoint = () => {
    if (live && live.info.state === "running") {
      account.receipts.save(live.info, live.partial());
      live.lastSaved = Date.now();
    }
  };
  const side = !!sessionId && account.branches.child(sessionId);
  let notify:
    Awaited<ReturnType<typeof createSessionHost>>["notify"] | undefined;
  const finish = (next?: ChatRun, effects?: RunEffects) => {
    if (!live) return;
    account.active.delete(id);
    notify?.({
      type: "state",
      job: { ...live.info, unread: true },
      side,
      next,
      effects,
    });
    if (account.env.LOCAL_CHAT_KEEPALIVE && !account.active.size)
      account.ctx.waitUntil(account.ctx.storage.deleteAlarm());
  };
  const db = account.db;
  const saved = sendAiChatMessage(
    db,
    body,
    account.now,
    {
      database: account.env.DB,
      sessionToken,
      sandbox: account.env.SKILL_SANDBOX,
      queuedFiles: queued?.queuedFiles
        ? account.sessions().then(({ ctx }) => queuedFiles(ctx, queued))
        : undefined,
      side,
      onStart: async (
        summary,
        { content, prompt, files, settings, providers, trace },
      ) => {
        const info: ChatRun = {
          id,
          session: summary,
          startedAt,
          state: "running",
          unread: false,
        };
        session.id = summary.id;
        account.busy.add(summary.id);
        const admit = () => {
          live = new ActiveReply(
            controller,
            info,
            content,
            !!files.length,
            trace,
          );
          account.active.set(id, live);
          if (account.env.LOCAL_CHAT_KEEPALIVE && account.active.size === 1)
            account.ctx.waitUntil(account.alarm());
          checkpoint();
          notify?.({ type: "state", job: { ...info }, side });
          admission?.resolve({ ...info });
        };
        if (upload?.streams)
          files.forEach((file, index) => {
            file.originalStream = upload.streams?.[index];
          });
        try {
          const host = await account.sessions();
          notify = host.notify;
          await host.refreshProviders(
            providers,
            [...account.active.values()]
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
    () => {
      if (live && Date.now() - live.lastSaved > 3000) checkpoint();
    },
    (frame) => {
      if (!live) return;
      live.seq = frame.seq;
      notify?.(frame);
      if (
        Date.now() - live.lastSaved > 3000 ||
        ("record" in frame && frame.record.kind === "tool")
      )
        checkpoint();
    },
  )
    .then(
      (result) => {
        if (!live) throw new Error("未创建普通聊天任务");
        live.info.state = "complete";
        live.info.session = result.session;
        account.receipts.save(live.info, {});
        return {
          ok: true,
          publish: (next?: ChatRun) => {
            const { createdPlanId, createdPlanTagId, boardView } = result;
            finish(next, { createdPlanId, createdPlanTagId, boardView });
          },
        };
      },
      (cause) => {
        const error = apiError(cause);
        if (live) {
          live.info.state = error.status === 499 ? "interrupted" : "failed";
          account.receipts.save(live.info, {
            ...live.partial(),
            error: error.message,
            status: error.status,
          });
        }
        return {
          ok: false,
          publish: () => {
            admission?.reject(error);
            finish();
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
