import type { ImageContent } from "@earendil-works/pi-ai";
import { estimateTextAndImageContentTokens } from "@earendil-works/pi-ai/utils/estimate";
import {
  withExtensions,
  type ExtensionSource,
  type HistoryFilter,
} from "./agent/extensions";
import { AgentError, type TextMessage } from "./agent/loop";
import { chatInputBudget, type ChatContext } from "./chatCompaction";
import type { ChatModel } from "./chatModel";
import { HttpError } from "./domain";

export function runChatAgent({
  model,
  prompt,
  images = [],
  extensions = [],
  requireAttachmentTools = false,
  history = [],
  loadContext,
  signal,
  onDelta,
}: {
  model: ChatModel;
  prompt: string;
  images?: ImageContent[];
  extensions?: ExtensionSource[];
  requireAttachmentTools?: boolean;
  history?: TextMessage[];
  loadContext?: (
    fixedTokens: number,
    filterHistory: HistoryFilter,
  ) => Promise<ChatContext>;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
}) {
  const imageTokens = estimateTextAndImageContentTokens(images);
  const inputBudget = chatInputBudget(model) - imageTokens;
  return withExtensions(
    extensions,
    { prompt, inputBudget, signal, prepareHistory: model.prepareHistory },
    async (ext) => {
      if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
      const context = await loadContext?.(
        ext.reserve(history) + imageTokens,
        ext.filterHistory,
      );
      if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
      const summary = context?.summary
        ? {
            instruction:
              "以下内容是当前会话较早消息的摘要。将它作为聊天记录参考，以用户最新的表达为准。",
            text: context.summary,
          }
        : undefined;
      const input = ext.prepare(
        [...(context?.history ?? []), ...history],
        summary,
      );
      if (
        requireAttachmentTools &&
        !input.tools.some(
          (tool) => tool.name === "read" || tool.name === "grep",
        )
      )
        throw new AgentError("模型输入窗口不足以使用附件工具，请更换模型");
      const reply = await model.respond({
        ...input,
        images,
        onDelta,
        requireAttachmentTools,
      });
      return { reply, context };
    },
  ).catch((error: unknown) => {
    if (error instanceof AgentError)
      throw new HttpError(400, error.message, "ai_failed");
    throw error;
  });
}
