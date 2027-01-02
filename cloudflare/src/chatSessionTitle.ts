import type { Context } from "@deepseek-ai/cordis";
import type { Session } from "@deepseek-ai/dsh-session";
import { extractTextContent } from "@deepseek-ai/dsh-llm/message";
import type { ChatModelBinding } from "../../shared/contracts";
import { errorFields, logger } from "../../shared/logger";

// The official title provider's model slot. A title model explicitly chosen in
// model allocation wins; otherwise the shared default or conversation model
// supplies the route.
export function installTitleModelPreference(ctx: Context) {
  let binding: ChatModelBinding | null | undefined;
  const service = ctx.get("auxiliaryModel");
  if (service) {
    ctx.effect(() =>
      service.registerPreference("session-title", () => {
        const current = binding;
        return current
          ? { model: { provider: current.providerId, model: current.model } }
          : { model: "primary" };
      }),
    );
  }
  return {
    set(next: ChatModelBinding | null | undefined) {
      binding = next;
    },
  };
}

function latestHumanMessageSeq(session: Session) {
  const events = session.snapshotEvents();
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index];
    if (event.type !== "user/message" || event.data.source.kind !== "user")
      continue;
    if (extractTextContent(event.data.content, { separator: "\n" }).trim())
      return event.seq;
  }
  return undefined;
}

export function installSessionTitleSync(
  ctx: Context,
  database: Pick<D1Database, "prepare">,
  now: () => Date,
  waitUntil: (promise: Promise<unknown>) => void,
) {
  const pending = new Map<string, Promise<void>>();
  const titleCalls = new Map<string, Set<Promise<void>>>();
  const attemptedSeq = new Map<string, number>();

  function writeTitle(sessionId: string, title: string) {
    const previous = pending.get(sessionId) ?? Promise.resolve();
    let next: Promise<void>;
    next = previous
      .catch(() => {})
      .then(async () => {
        await database
          .prepare(
            `UPDATE ai_chat_sessions SET title = ?, updated_at = MAX(updated_at, ?)
             WHERE id = ? AND user_id = 1 AND space = 'chat'`,
          )
          .bind(title, now().toISOString(), sessionId)
          .run();
      })
      .catch((error) => {
        logger.warn({
          event: "chat.title_sync_failed",
          sessionId,
          ...errorFields(error),
        });
      })
      .finally(() => {
        if (pending.get(sessionId) === next) pending.delete(sessionId);
      });
    pending.set(sessionId, next);
    waitUntil(next);
  }

  ctx.on(
    "session/event",
    (session, event) => {
      if (event.type !== "session/title") return;
      if (event.data.source.kind === "fallback") return;
      writeTitle(session.id, event.data.title);
    },
    { global: true },
  );
  ctx.on(
    "llm/stream",
    (options, next) => {
      if (
        options.purpose !== "session-title" ||
        options.sessionId === undefined
      )
        return next();
      const sessionId = String(options.sessionId);
      const live = ctx.sessions.get(options.sessionId);
      if (live) {
        const lastSeq = latestHumanMessageSeq(live);
        if (lastSeq !== undefined) attemptedSeq.set(sessionId, lastSeq);
      }
      let resolve!: () => void;
      const done = new Promise<void>((settle) => {
        resolve = settle;
      });
      let calls = titleCalls.get(sessionId);
      if (!calls) {
        calls = new Set();
        titleCalls.set(sessionId, calls);
      }
      calls.add(done);
      const finish = () => {
        calls.delete(done);
        if (!calls.size) titleCalls.delete(sessionId);
        resolve();
      };
      return (async function* () {
        try {
          yield* next();
        } finally {
          finish();
        }
      })();
    },
    { global: true },
  );

  async function settle(session: Session) {
    const service = ctx.get("sessionTitle");
    if (!service) return;
    const lastSeq = latestHumanMessageSeq(session);
    if (lastSeq === undefined) return;
    const sessionId = session.id;
    const calls = titleCalls.get(sessionId);
    if (calls?.size) await Promise.all([...calls]);
    // Let provider work append its durable session/title event.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const current = service.get(session);
    if (current?.source.kind === "user") {
      await pending.get(sessionId);
      return;
    }
    if (
      current?.source.kind === "provider" &&
      current.messageSeqs.includes(lastSeq)
    ) {
      await pending.get(sessionId);
      return;
    }
    // The automatic provider already ran for this message and failed; keep the
    // previous title instead of issuing an immediate duplicate request.
    if (attemptedSeq.get(sessionId) === lastSeq) {
      await pending.get(sessionId);
      return;
    }
    try {
      await service.refresh(session);
    } catch (error) {
      logger.warn({
        event: "chat.title_refresh_failed",
        sessionId,
        ...errorFields(error),
      });
    }
    await pending.get(sessionId);
  }

  return { settle };
}
