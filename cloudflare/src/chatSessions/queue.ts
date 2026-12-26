import type { Agent } from "@deepseek-ai/dsh-agent";
import type { Context } from "@deepseek-ai/cordis";
import {
  freezeMessage,
  MessageId,
  type UserMessage,
} from "@deepseek-ai/dsh-llm";
import { SessionId } from "@deepseek-ai/dsh-session";
import type { QueuedChatMessage } from "../../../shared/chatRuns";
import { bad, HttpError, text } from "../domain";
import { boundedText } from "../aiChat";

// DSH persists these fields on the inbox item. A side chat can inherit
// the event that inserted it, but may never run the parent's request.
export function queuedInput(message: UserMessage, session: string) {
  const block = message.content[0];
  if (
    !("queuedFor" in message) ||
    message.queuedFor !== session ||
    block?.type !== "text"
  )
    return;
  return {
    requestId: message.id,
    sessionId: session,
    space: "chat",
    content: block.text,
    reasoningEffort:
      "reasoningEffort" in message ? message.reasoningEffort : undefined,
  };
}

export function queueItems(
  messages: readonly UserMessage[],
  session: string,
): QueuedChatMessage[] {
  return messages.flatMap((message) => {
    const item = queuedInput(message, session);
    return item ? [{ id: message.id, content: item.content }] : [];
  });
}

export async function readQueue(ctx: Context, session: string) {
  const id = SessionId(session);
  const agent = ctx.agents.get(id);
  if (agent) return agent.inbox.nextTurn;
  if (!(await ctx.sessionPersistence.stat(id))) return [];
  using view = await ctx.sessionQuery.observeSession(id);
  return (view.projections?.values.inbox?.["next-turn"] ??
    []) as unknown as readonly UserMessage[];
}

export function updateQueue(
  agent: Agent,
  itemId: string | undefined,
  body: Record<string, unknown> | null,
) {
  const { inbox } = agent;
  if (itemId) {
    const item = inbox.nextTurn.find((m) => m.id === itemId);
    if (!item || !queuedInput(item, agent.id))
      throw new HttpError(409, "消息已不在队列中", "queue_changed");
    if (!body) inbox.remove(item.id);
    else
      inbox.replace(
        item.id,
        freezeMessage({
          ...item,
          content: [
            { type: "text", text: boundedText(body.content, 4000, "消息") },
          ],
        }),
      );
  } else {
    if (!body) return bad("请填写排队消息");
    const id = text(body.requestId);
    if (!/^[a-f0-9]{32}$/.test(id)) bad("聊天请求 ID 格式不正确");
    if (!inbox.nextTurn.some((m) => m.id === id))
      inbox.append(
        "next-turn",
        freezeMessage({
          id: MessageId(id),
          role: "user",
          source: { kind: "user" },
          queuedFor: agent.id,
          ...(body.reasoningEffort !== undefined && {
            reasoningEffort: text(body.reasoningEffort),
          }),
          content: [
            { type: "text", text: boundedText(body.content, 4000, "消息") },
          ],
        }),
      );
  }
  return queueItems(inbox.nextTurn, agent.id);
}
