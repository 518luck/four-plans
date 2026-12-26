import { sessionCommand } from "./controller";
import { HttpError } from "../domain";
import {
  freezeMessage,
  MessageId,
  type UserMessage,
} from "@deepseek-ai/dsh-llm";
import { fileKind } from "../../../shared/chatAttachments.mjs";
import { logger } from "../../../shared/logger";
import { httpErrorFields } from "../http";
import type { OpenSession } from "./host";
import type { PendingFile } from "../chatAttachments";

export async function prepareTurn(
  open: OpenSession,
  files: PendingFile[],
  requestId: string,
  prompt: string,
  controller: AbortController,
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
      logger.warn({
        event: "chat.attachment_save_failed",
        requestId,
        ...httpErrorFields(error),
      });
    }
  }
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
    async enqueue() {
      const waiting = agent.inbox.nextTurn.length > 0;
      if (!waiting && !files.length) {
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
      if (!queued) {
        const message = freezeMessage({
          id: MessageId(requestId),
          role: "user",
          source: { kind: "user", ...(uploads && { rpcId: requestId }) },
          content: [
            { type: "text", text: prompt },
            ...(uploads?.content ?? []),
          ],
        });
        if (!waiting) return agent.followup(message);
        // Follow-ups may arrive while the admitted prompt connects to MCP.
        agent.inbox.prepend("next-turn", message);
      }
      // rc.4 has no wake(). Restore the tail with followup to preserve FIFO.
      const [tail] = agent.inbox.splice("next-turn", -1, 1, []);
      if (!tail) throw new Error("消息队列为空");
      agent.followup(tail);
    },
    userImages,
    commitOriginals: files.some((file) => file.original)
      ? () => open.commitOriginals(session.id, files)
      : undefined,
    commitUploads: uploads && (() => uploads.binding.commit()),
    finish() {
      uploads?.binding[Symbol.dispose]();
    },
  };
}
export type ChatTurn = Awaited<ReturnType<typeof prepareTurn>>;
