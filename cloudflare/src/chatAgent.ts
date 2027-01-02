import type { AgentResult } from "./agent/loop";
import type { ChatTurn } from "./chatSessions/turn";
import type { ImageContent } from "./agent/messages";
import { imageTokens as estimateImages } from "./agent/context";
import {
  openExtensions,
  type ExtensionSource,
  type HistoryFilter,
} from "./agent/extensions";
import { AgentError, type TextMessage } from "./agent/messages";
import type { ChatContext } from "./chatCompaction";
import type { ChatModel } from "./chatModel";
import { HttpError } from "./domain";

export async function prepareChatAgent({
  model,
  turn,
  prompt,
  images = [],
  extensions = [],
  requireAttachmentTools = false,
  history = [],
  loadContext,
  signal,
  onDelta,
  retryAfterOutput,
}: {
  model: ChatModel;
  turn?: ChatTurn;
  prompt: string;
  images?: ImageContent[];
  extensions?: ExtensionSource[];
  requireAttachmentTools?: boolean;
  history?: TextMessage[];
  loadContext?: (
    fixedTokens: number,
    filterHistory: HistoryFilter,
    overflow?: ChatContext,
  ) => Promise<ChatContext>;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  retryAfterOutput?: boolean;
}) {
  const imageTokens = estimateImages(images);
  const inputBudget = model.inputTokens - imageTokens;
  const ext = await openExtensions(extensions, {
    prompt,
    inputBudget,
    signal,
    prepareHistory: model.prepareHistory,
  });
  try {
    if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
    const fixedTokens = ext.reserve(history) + imageTokens;
    let context = await loadContext?.(fixedTokens, ext.filterHistory);
    function prepare(
      context?: ChatContext,
      admitted?: Parameters<typeof ext.prepare>[2],
    ) {
      if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
      const summary = context?.summary
        ? {
            instruction:
              "以下内容是当前会话较早消息的摘要。将它作为聊天记录参考，以用户最新的表达为准。",
            text: context.summary,
          }
        : undefined;
      return ext.prepare(
        [...(context?.history ?? []), ...history],
        summary,
        admitted,
      );
    }
    const input = prepare(context);
    if (
      requireAttachmentTools &&
      !input.tools.some((tool) => tool.name === "read" || tool.name === "grep")
    )
      throw new AgentError(
        "attachment_context_overflow",
        "模型输入窗口不足以使用附件工具，请更换模型",
      );
    const request = model.prepare({
      ...input,
      turn,
      recover: async () => {
        if (!loadContext || !context?.history.length) return;
        const next = await loadContext(fixedTokens, ext.filterHistory, context);
        if (!next.checkpoint) return;
        context = next;
        return prepare(next, input.tools);
      },
      images,
      onDelta,
      retryAfterOutput,
      requireAttachmentTools,
    });
    return {
      options: request.options,
      close: ext.close,
      result: (result: AgentResult) => ({
        reply: request.result(result),
        context,
      }),
    };
  } catch (error) {
    await ext.close();
    throw error;
  }
}

export type ChatAnswer = ReturnType<
  Awaited<ReturnType<typeof prepareChatAgent>>["result"]
>;
