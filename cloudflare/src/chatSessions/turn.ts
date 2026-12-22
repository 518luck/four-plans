import { freezeMessage, MessageId } from "@deepseek-ai/dsh-llm";
import type { OpenSession } from "./host";
import type { PendingFile } from "../chatAttachments";

export async function prepareTurn(
  open: OpenSession,
  files: PendingFile[],
  requestId: string,
  prompt: string,
  controller: AbortController,
  discussionOnly: boolean,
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
  if (uploads)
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
  return {
    agent,
    controller,
    // Controller owns admission for discussion branches. Install the same
    // request and recovery hooks as every other turn before waking the agent.
    async enqueue() {
      if (discussionOnly) {
        await open.prompt(requestId, prompt, signal);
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
    userImages: uploads?.userImages,
    commitOriginals: uploads?.commitOriginals,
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
