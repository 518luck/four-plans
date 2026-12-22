import type { Context } from "@deepseek-ai/cordis";
import type { ChatUsage } from "../../../shared/contracts";
import type { OpenSession } from "./host";
import type { ChatTrajectory } from "../chatTrajectory";
import { HttpError } from "../domain";

// A fork can end at the right event and still lack earlier D1-only turns.
// Compare text in order, including existing branches with fresh inherited ids.
export async function matchesDiscussionHistory(
  db: D1DatabaseSession,
  { session }: OpenSession,
) {
  if (session.header.origin !== "side") return false;
  const history: { role: string; content: string }[] = [];
  for (const event of session.snapshotEvents()) {
    if (event.type === "turn/end" && event.data.reason.kind !== "completed")
      return false;
    if (event.type === "user/message") {
      const parts = event.data.content;
      if (parts.some((part) => part.type !== "text")) return false;
      history.push({
        role: "user",
        content: parts
          .flatMap((part) => (part.type === "text" ? [part.text] : []))
          .join(""),
      });
    } else if (event.type === "assistant/message") {
      const parts = event.data.message.content;
      if (parts.some((part) => part.type === "tool-call")) return false;
      history.push({
        role: "assistant",
        content: parts
          .flatMap((part) => (part.type === "text" ? [part.text] : []))
          .join("")
          .trim(),
      });
    }
  }
  if (!history.length) return false;
  const { results } = await db
    .prepare(
      "SELECT role,content FROM ai_chat_messages WHERE session_id=? ORDER BY rowid",
    )
    .bind(session.id)
    .all<{ role: string; content: string }>();
  return (
    results.length === history.length &&
    results.every(
      ({ role, content }, i) =>
        role === history[i].role && content === history[i].content,
    )
  );
}

// Only a complete DSH prefix can be sent directly through Controller.prompt.
// Other branches supply their saved D1 history to the same AgentLoop.
export function nativeDiscussion(
  ctx: Context,
  open: OpenSession,
  requestId: string,
  prompt: string,
  signal: AbortSignal,
  selection: { provider: string; model: string },
) {
  const { agent, session } = open;
  const sessionId = session.id;
  async function native(
    trace: ChatTrajectory,
    system: string,
    onDelta?: (text: string) => void,
  ) {
    signal.throwIfAborted();
    const after = session.seq;
    const stop = () => open.cancel();
    signal.addEventListener("abort", stop, { once: true });
    const off = agent.ctx.on(
      "agent/assistant-stream",
      (event) => {
        if (
          event.agent !== agent ||
          event.frame.type !== "chunk" ||
          signal.aborted
        )
          return;
        const chunk = event.frame.chunk;
        if (chunk.type === "text-delta") onDelta?.(chunk.text);
        if (chunk.type === "reasoning-delta") trace.thinking(chunk.text);
      },
      { global: true },
    );
    try {
      agent.ctx.systemPrompt.section({
        name: "four-plans",
        order: 0,
        text: system,
        interpolate: false,
        complete: true,
      });
      open.model.select(selection);
      const model = agent.model.current();
      if (!model) throw new HttpError(400, "侧边聊天模型未配置");
      trace.begin(model.model, model.provider, [], { engine: "DSH" });
      await ctx.typertGateway.invoke({
        peer: ctx.connection.browserPeer,
        namespace: "session",
        method: "prompt",
        args: {
          request: {
            sessionId,
            requestId,
            mode: "queue",
            content: [{ type: "text", text: prompt }],
          },
        },
        signal,
      });
      if (signal.aborted) stop();
      await agent.whenIdle();
      if (signal.aborted) throw new HttpError(499, "已停止生成", "cancelled");
      const events = session.snapshotEvents().slice(after).reverse();
      const end = events.find((e) => e.type === "turn/end");
      const message = events.find((e) => e.type === "assistant/message")?.data;
      const text = message?.message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("")
        .trim();
      if (!text || end?.data.reason.kind !== "completed")
        throw new HttpError(502, "侧边聊天生成未完成", "ai_failed");
      const u = message?.usage;
      const usage: ChatUsage = {
        contextTokens: u?.totalTokens ?? 0,
        estimated: !u?.totalTokens,
        turn: u
          ? {
              input: u.inputTokens,
              output: u.outputTokens,
              cacheRead: u.cacheReadTokens ?? 0,
              cacheWrite: u.cacheWriteTokens ?? 0,
              totalTokens: u.totalTokens ?? u.inputTokens + u.outputTokens,
            }
          : undefined,
      };
      trace.nativeReply(text, usage.turn);
      return { reply: { text, usage }, context: undefined };
    } finally {
      off();
      signal.removeEventListener("abort", stop);
    }
  }
  return {
    native,
    finish: async () => {
      try {
        await open.close();
      } catch {
        console.warn("DSH 侧聊关闭失败", requestId);
      }
    },
  };
}
export type NativeDiscussion = ReturnType<typeof nativeDiscussion>;
