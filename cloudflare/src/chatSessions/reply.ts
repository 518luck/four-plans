import { cookieToken } from "../auth";
import { HttpError } from "../domain";
import type { ChatHost } from "../chatHost";
import { prepareAiChatMessage } from "../aiChat";
import { replyThinking, replyToolCalls } from "../../../shared/trajectory";
import type { ChatRun } from "../../../shared/chatRuns";
import { logger } from "../../../shared/logger";
import { httpErrorFields } from "../http";
import { prepareTurn } from "./turn";
import { attach, followSession } from "./business";
import { queuedFiles, type InboxItem } from "./queue";
import { chatUpload, type ChatUpload } from "./originals";
import type { OpenSession } from "./host";

type Input = Record<string, unknown> & { queued?: InboxItem };
export async function submit(
  account: ChatHost,
  request: Request,
  httpRequestId?: string,
) {
  const upload = await chatUpload(request, [
    "sessionId",
    "space",
    "persona",
    "providerId",
    "model",
    "includeContext",
  ]);
  return admit(
    account,
    upload.body,
    cookieToken(request),
    upload,
    httpRequestId,
  );
}

// Coalesce retries even before the first request has a session or an Agent.
// After admission the durable receipt or the D1 assistant message owns the id.
export async function admit(
  account: ChatHost,
  body: Input,
  sessionToken: string,
  upload?: ChatUpload,
  httpRequestId?: string,
): Promise<ChatRun> {
  const id = body.requestId;
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{32}$/.test(id) ||
    body.space !== "chat"
  )
    throw new HttpError(400, "普通聊天请求无效");
  const pending = account.admissions.get(id);
  if (pending === null)
    throw new HttpError(409, "此请求正在生成", "run_active");
  if (pending) return pending;
  const accepting = accept(
    account,
    body,
    id,
    sessionToken,
    upload,
    httpRequestId,
  );
  account.admissions.set(id, accepting);
  try {
    return await accepting;
  } finally {
    account.admissions.delete(id);
  }
}

async function accept(
  account: ChatHost,
  body: Input,
  id: string,
  sessionToken: string,
  upload?: ChatUpload,
  httpRequestId?: string,
) {
  const existing = await account.receipts.read(id);
  if (existing) return existing;
  const sessionId = body.sessionId;
  if (
    sessionId !== undefined &&
    (typeof sessionId !== "string" || !/^[a-f0-9]{24}$/.test(sessionId))
  )
    throw new HttpError(400, "会话编号无效");
  account.reserve(sessionId);
  let open: OpenSession | undefined;
  let session = sessionId;
  const side = !!sessionId && account.branches.child(sessionId);
  async function release() {
    try {
      await open?.close();
    } catch (error) {
      logger.warn({
        event: "chat.session_flush_failed",
        requestId: id,
        sessionId: session,
        ...(httpRequestId && { httpRequestId }),
        ...httpErrorFields(error),
      });
    } finally {
      if (session) account.writers.delete(session);
      if (account.env.LOCAL_CHAT_KEEPALIVE && !account.writers.size)
        account.ctx.waitUntil(account.ctx.storage.deleteAlarm());
    }
  }
  try {
    const host = await account.sessions();
    async function prepare(input: Input, upload?: ChatUpload) {
      const controller = new AbortController();
      const requestId = input.requestId as string;
      const startedAt = Date.now();
      let lastSaved = 0;
      let seq = 0;
      const { queued } = input;
      const plan = await prepareAiChatMessage(
        account.db,
        input,
        account.now,
        {
          database: account.env.DB,
          bucket: account.env.FILES,
          openArtifactsOrigin: account.env.OPEN_ARTIFACTS_ORIGIN,
          openArtifactsPublicOrigin: account.env.OPEN_ARTIFACTS_PUBLIC_ORIGIN,
          openArtifactsSsoSecret: account.env.OPEN_ARTIFACTS_SSO_SECRET,
          // ChatHost is registered for the portal's only account DO (`user:1`);
          // the Host identity and MCP token are still keyed by this user id.
          portalUserId: 1,
          sessionToken,
          sandbox: account.env.SKILL_SANDBOX,
          side,
          background: true,
          queuedFiles: queued?.queuedFiles
            ? queuedFiles(host.ctx, queued)
            : undefined,
        },
        controller.signal,
        () => checkpoint(),
        (frame) => {
          seq = frame.seq;
          host.notify(frame);
          checkpoint("record" in frame && frame.record.kind === "tool");
        },
      );
      host.setTitleModel(plan.titleModel);
      if (!plan.session || !plan.trace) throw new Error("缺少聊天会话");
      const { session: summary, files, content, trace } = plan;
      if (!session) account.reserve(summary.id);
      session = summary.id;
      const info: ChatRun = {
        id: requestId,
        session: summary,
        startedAt,
        state: "running",
        unread: false,
      };
      function partial() {
        return {
          content,
          hadFiles: !!files.length,
          reply: trace.records
            .filter((r) => r.kind === "message")
            .map((r) => r.text)
            .join("")
            .trim(),
          thinking: replyThinking(trace, true),
          toolCalls: replyToolCalls(trace),
        };
      }
      function checkpoint(force = false) {
        if (!force && (!lastSaved || Date.now() - lastSaved <= 3000)) return;
        account.receipts.save(info, partial());
        lastSaved = Date.now();
      }
      if (upload?.streams)
        files.forEach((file, index) => {
          file.originalStream = upload.streams?.[index];
        });
      const models = host.ctx.agents.list().flatMap((agent) => {
        const model = agent.model.current();
        return model
          ? [{ providerId: model.provider, model: model.model }]
          : [];
      });
      const turnSession = { ...summary, ...queued?.queuedModel };
      await host.refreshProviders(plan.providers, [...models, turnSession]);
      host.refreshDefaults(plan.settings);
      open ??= await host.openSession(turnSession, controller.signal);
      let turn;
      try {
        turn = await prepareTurn(
          open,
          files,
          requestId,
          plan.prompt,
          controller,
          queued,
        );
        await upload?.finish?.();
        await plan.createSession?.();
      } catch (error) {
        turn?.finish();
        if (plan.createSession) {
          const draft = open;
          open = undefined;
          await draft.close();
          await host.remove(summary.id);
        }
        throw error;
      }
      const writer = {
        id: requestId,
        sessionId: summary.id,
        controller,
        queueWrites: new Set<Promise<unknown>>(),
        snapshot: (includeTrace: boolean) => ({
          ...info,
          ...partial(),
          ...(includeTrace && { trace: { seq, records: trace.records } }),
        }),
      };
      function accept() {
        checkpoint(true);
        account.writers.set(summary.id, writer);
        host.notify({ type: "state", job: info, side });
      }
      return { info, writer, turn, plan, partial, accept };
    }
    const first = await prepare(body, upload);
    // A rejected resume must leave the inbox item editable and unacknowledged.
    const model = body.queued
      ? await attach(first).catch(async (error) => {
          throw await first.plan.failure(error);
        })
      : undefined;
    first.accept();
    if (account.env.LOCAL_CHAT_KEEPALIVE)
      account.ctx.waitUntil(
        account.alarm().catch((error) => {
          logger.warn({
            event: "chat.keepalive_failed",
            sessionId: first.info.session.id,
            requestId: first.info.id,
            ...(httpRequestId && { httpRequestId }),
            ...httpErrorFields(error),
          });
        }),
      );
    account.ctx.waitUntil(
      followSession(
        first,
        prepare,
        account.receipts,
        side,
        host.notify,
        release,
        model,
        httpRequestId,
        host.settleTitle,
      ).catch((error) => {
        logger.error({
          event: "chat.background_run_failed",
          sessionId: first.info.session.id,
          requestId: first.info.id,
          ...(httpRequestId && { httpRequestId }),
          stage: "run",
          ...httpErrorFields(error),
        });
      }),
    );
    return first.info;
  } catch (error) {
    await release();
    throw error;
  }
}
