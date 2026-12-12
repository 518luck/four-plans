import { withExtensions, type ExtensionSource } from "./agent/extensions";
import type { TextMessage } from "./agent/loop";
import { chatInputBudget, type ChatContext } from "./chatCompaction";
import type { ChatModel } from "./chatModel";
import { HttpError } from "./domain";

export function runChatAgent({
  model,
  prompt,
  extensions = [],
  history = [],
  loadContext,
  signal,
  onDelta,
}: {
  model: ChatModel;
  prompt: string;
  extensions?: ExtensionSource[];
  history?: TextMessage[];
  loadContext?: (fixedTokens: number) => Promise<ChatContext>;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
}) {
  const inputBudget = chatInputBudget(model);
  // Provider message ordering runs after any application history filters.
  const normalize = () => ({ transformHistory: model.prepareHistory });
  return withExtensions(
    [...extensions, normalize],
    { prompt, inputBudget, signal },
    async (ext) => {
      if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
      const context = await loadContext?.(ext.reserve(history));
      if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
      const summary =
        context?.summary &&
        [
          "以下内容是当前会话较早消息的摘要。将它作为聊天记录参考，以用户最新的表达为准。",
          JSON.stringify(context.summary),
        ].join("\n");
      const input = ext.prepare(
        [...(context?.history ?? []), ...history],
        summary,
      );
      const reply = await model.respond({ ...input, onDelta });
      return { reply, context };
    },
  );
}
