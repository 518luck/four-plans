import { sessionCommand } from "./controller";
import type { ExecuteTurn } from "./business";
import { HttpError } from "../domain";
import {
  freezeMessage,
  MessageId,
  type UserMessage,
} from "@deepseek-ai/dsh-llm";
import { fileKind } from "../../../shared/chatAttachments.mjs";
import type { OpenSession } from "./host";
import type { PendingFile } from "../chatAttachments";

export async function prepareTurn(
  open: OpenSession,
  files: PendingFile[],
  requestId: string,
  prompt: string,
  controller: AbortController,
  execute: ExecuteTurn,
  queued?: UserMessage,
) {
  const { agent, session } = open;
  if (agent.inbox.nextTurn[0]?.id !== queued?.id)
    throw new HttpError(409, "请先继续发送或移除待发消息", "pending_input");
  const { signal } = controller;
  let uploads: Awaited<ReturnType<OpenSession["prepare"]>> | undefined;
  if (files.length && !queued) {
    const original = files.some((file) => file.originalStream);
    try {
      uploads = await open.prepare(session, files, requestId, signal);
    } catch (error) {
      if (original || signal.aborted) {
        throw error;
      }
      console.warn("DSH 附件记录失败", requestId);
    }
  }
  const off =
    uploads &&
    agent.ctx.on(
      "session/event",
      (owner, event) => {
        if (
          owner === session &&
          event.type === "user/message" &&
          event.data.id === requestId
        )
          uploads.binding.commit();
      },
      { global: true },
    );
  // Only standalone images are sent directly. PDF pages stay available to tools.
  const imageSlots = files.flatMap((file) =>
    (file.images ?? []).map(() => fileKind(file.name) === "image"),
  );
  const userImages = (queued?.content ?? uploads?.content)
    ?.filter((block) => block.type === "image")
    .filter((_, index) => imageSlots[index]);
  return {
    agent,
    controller,
    // Install the business plugin before the first input wakes the agent.
    execute: () =>
      execute({
        agent,
        expected: queued?.id,
        enqueue: async () => {
          if (queued) {
            // Only explicit resume calls enqueue for a queued prompt. rc.4 has
            // no wake(), so put the tail back with followup to preserve FIFO.
            const [tail] = agent.inbox.splice("next-turn", -1, 1, []);
            if (!tail) throw new Error("消息队列为空");
            agent.followup(tail);
            return;
          }
          if (!files.length) {
            await sessionCommand(
              open.ctx,
              "prompt",
              {
                sessionId: agent.id,
                requestId,
                mode: "queue",
                content: [{ type: "text", text: prompt }],
              },
              signal,
            );
            return;
          }
          agent.followup(
            freezeMessage({
              id: MessageId(requestId),
              role: "user",
              source: { kind: "user", ...(uploads && { rpcId: requestId }) },
              content: [
                { type: "text", text: prompt },
                ...(uploads?.content ?? []),
              ],
            }),
          );
        },
      }),
    userImages,
    commitOriginals: files.some((file) => file.original)
      ? () => open.commitOriginals(session.id, files)
      : undefined,
    finish() {
      off?.();
      uploads?.binding[Symbol.dispose]();
    },
  };
}
export type ChatTurn = Awaited<ReturnType<typeof prepareTurn>>;
