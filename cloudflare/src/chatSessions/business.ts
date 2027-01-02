import type { Context } from "@deepseek-ai/cordis";
import {
  requestIdentity,
  type ChatRun,
  type ChatProgress,
  type RunNotice,
  type RunSnapshot,
} from "../../../shared/chatRuns";
import type { ChatPlan } from "../aiChat";
import { apiError, httpErrorFields } from "../http";
import { HttpError } from "../domain";
import { logger } from "../../../shared/logger";
import { installModel } from "../agent/loop";
import { queuedInput } from "./queue";
import type { ChatTurn } from "./turn";
import type { Receipts } from "./receipts";
import type { Session } from "@deepseek-ai/dsh-session";

// Only the HTTP-side resources that outlive a model call. AgentRegistry owns
// running/idle, the Inbox owns pending messages and D1 owns committed replies.
export interface ReplyWriter {
  id: string;
  sessionId: string;
  controller: AbortController;
  queueWrites: Set<Promise<unknown>>;
  snapshot: (withTrace: boolean) => RunSnapshot;
}
type Reply = {
  info: ChatRun;
  accept: () => void;
  writer: ReplyWriter;
  turn: ChatTurn;
  plan: ChatPlan;
  partial: () => Pick<
    ChatProgress,
    "content" | "reply" | "hadFiles" | "thinking" | "toolCalls"
  >;
};
type Notice = Extract<RunNotice, { type: "state" }>;

// Configure the selected model before DSH captures it and its available tools.
// A queued reply never enqueues, calls a provider, or starts another driver.
export async function attach(reply: Reply) {
  const { turn, plan } = reply;
  const request = await plan.prepare(turn);
  let read!: ReturnType<typeof installModel>;
  const plugin = turn.agent.ctx.plugin({
    name: "four-plans-model",
    apply(ctx: Context) {
      ctx.effect(() => request.close);
      read = installModel(ctx, turn.agent, request.options);
    },
  });
  try {
    await plugin;
  } catch (error) {
    await plugin.dispose();
    throw error;
  }
  return {
    read: () => request.result(read()),
    commit: request.commit,
    close: () => plugin.dispose(),
  };
}

// One subscription covers a whole batch. DSH starts each following turn and
// returns its claim if the guard rejects before step/start.
export async function followSession(
  first: Reply,
  prepare: (
    input: NonNullable<ReturnType<typeof queuedInput>>,
  ) => Promise<Reply>,
  receipts: Receipts,
  side: boolean,
  notify: (event: RunNotice) => void,
  release: () => Promise<void>,
  model?: Awaited<ReturnType<typeof attach>>,
  httpRequestId?: string,
  settleTitle?: (session: Session) => Promise<void>,
) {
  const { agent } = first.turn;
  let current = first;
  let saved: Notice | undefined;
  function logBackgroundFailure(stage: string, error: unknown) {
    logger.error({
      event: "chat.background_run_failed",
      sessionId: current.info.session.id,
      requestId: current.info.id,
      ...(httpRequestId && { httpRequestId }),
      stage,
      ...httpErrorFields(error),
    });
  }
  async function close() {
    const activeModel = model;
    model = undefined;
    await activeModel?.close();
    current.turn.finish();
    await Promise.allSettled(current.writer.queueWrites);
  }
  async function fail(cause: unknown) {
    const error = apiError(await current.plan.failure(cause), {
      sessionId: current.info.session.id,
      requestId: current.info.id,
      ...(httpRequestId && { httpRequestId }),
    });
    const job: ChatRun = {
      ...current.info,
      state: error.status === 499 ? "interrupted" : "failed",
      unread: true,
    };
    receipts.save(job, {
      ...current.partial(),
      error: error.message,
      status: error.status,
    });
    saved = { type: "state", job, side };
    await close();
  }
  function subscribe(ctx: Context) {
    ctx.on(
      "session/event",
      (session, event) => {
        if (session !== agent.session) return;
        if (
          event.type === "user/message" &&
          requestIdentity(event.data) === current.info.id
        )
          current.turn.commitUploads?.();
      },
      { global: true },
    );
    // DSH routes agent events to this agent's Cordis scope.
    ctx.on("agent/turn-stopping", async () => {
      if (agent.inbox.nextStep.length) return;
      if (!model) throw new Error("本轮未准备");
      const result = await model.commit(model.read());
      await settleTitle?.(agent.session);
      const { createdPlanId, createdPlanTagId, session } = result;
      const job: ChatRun = {
        ...current.info,
        session,
        state: "complete",
        unread: true,
      };
      receipts.save(job, {});
      saved = {
        type: "state",
        job,
        side,
        effects: { createdPlanId, createdPlanTagId },
      };
      await close();
      const head = agent.inbox.nextTurn[0];
      if (!head) return;
      const input = queuedInput(head, agent.id);
      if (!input) return;
      // A rejected next input must not mark the committed turn as failed.
      // DSH returns the next claim on a pre-step exception.
      try {
        current = await prepare(input);
        model = await attach(current);
      } catch (error) {
        if (!(error instanceof HttpError && error.status === 499))
          logger.warn({
            event: "chat.queue_prepare_failed",
            sessionId: input.sessionId,
            requestId: input.requestId,
            ...httpErrorFields(error),
          });
        // Without a prepared model the pre-step guard returns the input.
        // The application reports the error when the user retries explicitly.
        return;
      }
    });
    ctx.on("agent/pre-step", (event, next) => {
      if (event.step === 1) {
        if (
          !model ||
          !event.messages.some((m) => requestIdentity(m) === current.info.id)
        )
          throw new Error("无法准备排队消息，已暂停发送");
        if (saved) {
          current.accept();
          notify({ ...saved, next: current.info });
          saved = undefined;
        }
      }
      return next();
    });
  }
  const plugin = agent.ctx.plugin({
    name: "four-plans-chat",
    apply: subscribe,
  });
  try {
    await plugin;
    model ??= await attach(first);
    await first.turn.enqueue();
    await agent.whenIdle();
    // Cancellation and model errors skip turn-stopping. AgentLoop contains
    // driver errors; read the recorded SDK failure without committing.
    if (!saved) {
      model?.read();
      throw new Error("生成未完成");
    }
  } catch (error) {
    if (!saved) {
      try {
        await fail(error);
      } catch (failure) {
        logBackgroundFailure("fail", failure);
      }
    } else {
      logBackgroundFailure("run", error);
    }
  } finally {
    try {
      if (model) await close();
    } catch (error) {
      logBackgroundFailure("close", error);
    }
    try {
      await plugin.dispose();
    } catch (error) {
      logBackgroundFailure("dispose", error);
    } finally {
      try {
        await release();
      } catch (error) {
        logBackgroundFailure("release", error);
      }
    }
    if (saved) {
      try {
        notify(saved);
      } catch (error) {
        logBackgroundFailure("notify", error);
      }
    }
  }
}
