import type { ChatTrajectory } from "./chatTrajectory";
import type { AgentTool, AgentLoopConfig } from "@earendil-works/pi-agent-core";
import { catalogImageInput } from "./modelWindows";
import type { ImageContent, Model } from "@earendil-works/pi-ai";
import type { AiChatTool, ChatTokenCounts } from "../../shared/contracts";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { runAgent, type TextMessage } from "./agent/loop";
import { chatTimeout, createChatStreams } from "./chatStreams";
import { chatUsage } from "./chatUsage";
import { bad, HttpError } from "./domain";
import {
  requireLlmProvider,
  llmOutputTokens,
  requestLlmText,
  type StoredLlmProvider,
} from "./llm";

const replyTokens = 2048;

export function chatModelLimits(provider: StoredLlmProvider, modelId: string) {
  const spec = provider.models.find(({ id }) => id === modelId);
  const contextWindow = spec?.contextWindow;
  const maxOutputTokens = Math.min(
    spec?.maxOutputTokens ?? Infinity,
    contextWindow ? Math.max(1, Math.floor(contextWindow / 4)) : Infinity,
  );
  const outputTokens = llmOutputTokens(
    provider.protocol,
    modelId,
    replyTokens,
    maxOutputTokens,
  );
  const inputTokens = Math.min(
    spec?.inputTokenLimit ?? Infinity,
    contextWindow === undefined ? Infinity : contextWindow - outputTokens,
  );
  return {
    contextWindow: contextWindow ?? spec?.inputTokenLimit ?? 0,
    inputTokens,
    maxOutputTokens,
  };
}

type ChatRequest = {
  prompt: string;
  images?: ImageContent[];
  history: TextMessage[];
  system: string;
  systemWithoutTools: string;
  tools: AgentTool[];
  requireAttachmentTools?: boolean;
  transformContext: AgentLoopConfig["transformContext"];
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
};

export function createChatModel(
  provider: StoredLlmProvider,
  modelId: string,
  requestedEffort: unknown,
  trajectory?: ChatTrajectory,
) {
  const limits = chatModelLimits(provider, modelId);
  const reasoningEffort = getReasoningOptions(
    provider.protocol,
    modelId,
  )?.levels.find((level) => level === requestedEffort);
  if (requestedEffort !== undefined && !reasoningEffort)
    bad("当前模型不支持所选思考强度");

  const imageInput = catalogImageInput(provider.baseUrl, modelId) !== false;
  const model: Model<"anthropic-messages" | "openai-completions"> = {
    id: modelId,
    name: modelId,
    api:
      provider.protocol === "anthropic"
        ? "anthropic-messages"
        : "openai-completions",
    provider: provider.id,
    baseUrl: provider.baseUrl,
    reasoning: Boolean(reasoningEffort && reasoningEffort !== "none"),
    input: imageInput ? ["text", "image"] : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: limits.contextWindow,
    maxTokens: replyTokens,
  };

  function prepareHistory(history: TextMessage[]) {
    // Anthropic requires the first message to have the user role.
    if (provider.protocol === "anthropic" && history[0]?.role === "assistant")
      return [
        { role: "user" as const, content: "请延续以下对话。" },
        ...history,
      ];
    return history;
  }

  const summaries: (ChatTokenCounts | undefined)[] = [];

  async function prepareSummary(
    db: Pick<D1Database, "prepare">,
    tool: AiChatTool,
  ) {
    const system = tool.extension!.prompt;
    const target = tool.binding?.model ?? modelId;
    const providerId = tool.binding?.providerId ?? provider.id;
    const failed = (error: unknown) =>
      trajectory?.auxiliary(
        "compacted",
        target,
        providerId,
        system,
      )(undefined, undefined, error);
    let connection = provider;
    if (tool.binding) {
      try {
        connection = await requireLlmProvider(db, tool.binding);
      } catch (error) {
        failed(error);
        if (error instanceof HttpError) return;
        throw error;
      }
    }
    const budget = chatModelLimits(connection, target);
    async function summarize(
      user: string,
      maxTokens: number,
      signal?: AbortSignal,
    ) {
      const settle = trajectory?.auxiliary(
        "compacted",
        target,
        providerId,
        system,
        user,
      );
      let counts: ChatTokenCounts | undefined;
      try {
        const output = await requestLlmText(connection, target, {
          system,
          user,
          maxTokens,
          signal,
          maxOutputTokens: budget.maxOutputTokens,
          timeoutMs: 8000,
          onOptions: settle?.options,
          onUsage: (usage) => {
            counts = usage;
            summaries.push(usage);
          },
        });
        settle?.(output, counts);
        return output;
      } catch (error) {
        settle?.(undefined, counts, error);
        throw error;
      }
    }
    return { system, inputTokens: budget.inputTokens, summarize, failed };
  }

  async function respond({
    prompt,
    images = [],
    history,
    system,
    systemWithoutTools,
    tools,
    requireAttachmentTools,
    transformContext,
    signal,
    onDelta,
  }: ChatRequest) {
    const streams = createChatStreams(
      provider,
      model,
      limits.maxOutputTokens,
      reasoningEffort,
      Boolean(onDelta),
      trajectory?.thinking,
    );
    const timeout = AbortSignal.timeout(chatTimeout);
    const toolRunSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const run = (withTools: boolean) =>
      runAgent({
        model,
        prompt,
        images,
        history,
        onDelta,
        trajectory,
        requestOptions: {
          protocol: provider.protocol,
          tools: withTools,
          maxTokens: llmOutputTokens(
            provider.protocol,
            modelId,
            replyTokens,
            limits.maxOutputTokens,
          ),
          ...(reasoningEffort && { reasoningEffort }),
        },
        system: withTools ? system : systemWithoutTools,
        tools: withTools ? tools : [],
        transformContext: withTools ? transformContext : undefined,
        signal: tools.length || images.length ? toolRunSignal : signal,
        stream:
          withTools || images.length ? streams.streamPi : streams.streamText,
      });
    let result = await run(Boolean(tools.length));
    if (
      tools.length &&
      !result.text &&
      !toolRunSignal.aborted &&
      result.reply?.stopReason === "error" &&
      streams.rejectedTools(result.reply.errorMessage ?? "")
    ) {
      if (requireAttachmentTools) bad("当前模型不支持附件工具，请更换模型");
      result = await run(false);
    }
    if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
    if ((tools.length || images.length) && timeout.aborted)
      throw new HttpError(400, "模型请求超时，请稍后重试", "ai_failed");
    if (streams.failure !== undefined) throw streams.failure;
    const { reply } = result;
    if (reply?.stopReason === "error")
      throw new HttpError(400, "模型接口无法完成请求", "ai_failed");
    if (
      !reply ||
      (reply.stopReason !== "stop" && reply.stopReason !== "length")
    )
      throw new HttpError(400, "模型未返回有效文本", "ai_empty");
    let text = result.text.trim();
    if (!text) throw new HttpError(400, "模型未返回有效文本", "ai_empty");
    if (reply.stopReason === "length") {
      const notice = "\n\n（已达到输出上限，回复可能不完整。）";
      onDelta?.(notice);
      text += notice;
    }
    return {
      text,
      usage: chatUsage(result.contextUsage, [...summaries, ...result.usage]),
    };
  }

  return {
    imageInput,
    inputTokens: limits.inputTokens,
    prepareHistory,
    prepareSummary,
    respond,
  };
}

export type ChatModel = ReturnType<typeof createChatModel>;
