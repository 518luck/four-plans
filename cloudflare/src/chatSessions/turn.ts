import {
  freezeMessage,
  MessageId,
  type UserMessage,
} from "@deepseek-ai/dsh-llm";
import type { OpenSession } from "./host";
import type { PendingFile } from "../chatAttachments";

export async function prepareTurn(
  open: OpenSession,
  files: PendingFile[],
  requestId: string,
  prompt: string,
  controller: AbortController,
) {
  const { agent, session } = open;
  const { signal } = controller;
  const original = files.some((file) => file.originalStream);
  let uploads: Awaited<ReturnType<OpenSession["prepare"]>> | undefined;
  if (files.length) {
    try {
      uploads = await open.prepare(session, files, requestId, signal);
    } catch (error) {
      if (original || signal.aborted) {
        await open.close();
        throw error;
      }
      console.warn("DSH 附件记录失败", requestId);
    }
  }
  const message: UserMessage = freezeMessage({
    id: MessageId(requestId),
    role: "user",
    source: { kind: "user", ...(uploads && { rpcId: requestId }) },
    content: [{ type: "text", text: prompt }, ...(uploads?.content ?? [])],
  });
  if (uploads)
    agent.ctx.on(
      "session/event",
      (owner, event) => {
        if (
          owner === session &&
          event.type === "user/message" &&
          event.data.id === message.id
        )
          uploads.binding.commit();
      },
      { global: true },
    );
  return {
    agent,
    message,
    controller,
    async finish() {
      uploads?.binding[Symbol.dispose]();
      try {
        await open.close();
      } catch {
        console.warn("DSH 会话刷新失败", requestId);
      }
    },
  };
}
export type ChatTurn = Awaited<ReturnType<typeof prepareTurn>>;
