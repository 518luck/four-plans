import type { PiTurn } from "./chatSessions/piTurn";
import type { TraceRecord } from "../../shared/trajectory";
import type { ChatTrajectory } from "./chatTrajectory";
import type { AgentTool, AgentLoopConfig } from "@earendil-works/pi-agent-core";
import { DEFAULT_COMPACTION_SETTINGS } from "@earendil-works/pi-coding-agent/compaction";
import { compactionPlan, modelWindow } from "../../shared/chatWindow.mjs";
import { catalogModel, withCatalogWindows } from "./modelWindows";
import {
  isContextOverflow,
  type ImageContent,
  type Model,
} from "@earendil-works/pi-ai";
import {
  AI_CHAT_SANDBOX_TIMEOUT_MS,
  type ChatTokenCounts,
} from "../../shared/contracts";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { assistantMessage, runAgent, type TextMessage } from "./agent/loop";
import { chatTimeout, createChatStreams } from "./chatStreams";
import { chatUsage } from "./chatUsage";
import { bad, HttpError } from "./domain";
import {
  llmOutputTokens,
  requestLlmMessages,
  type StoredLlmProvider,
} from "./llm";

const defaultReplyTokens = 2048;

export function chatModelLimits(
  provider: StoredLlmProvider,
  modelId: string,
  fallbackTokens = defaultReplyTokens,
) {
  const saved = provider.models.find(({ id }) => id === modelId);
  const [spec] = withCatalogWindows(provider.baseUrl, [
    saved ?? { id: modelId },
  ]);
  const { contextWindow, inputTokenLimit } = modelWindow(spec);
  const catalog = catalogModel(provider.baseUrl, modelId);
  const declared = spec.maxOutputTokens ?? catalog?.maxTokens;
  const plan = compactionPlan(spec, DEFAULT_COMPACTION_SETTINGS);
  // Only auxiliary requests and unknown models use the conservative window cap.
  const maxOutputTokens = Math.min(
    declared ?? Infinity,
    contextWindow ? Math.max(1, Math.floor(contextWindow / 4)) : Infinity,
  );
  const replyTokens =
    declared ??
    llmOutputTokens(
      provider.protocol,
      modelId,
      fallbackTokens,
      maxOutputTokens,
    );
  // Do not subtract the entire model maximum from history.
  const outputTokens = Math.min(
    replyTokens,
    plan?.settings.reserveTokens ?? Infinity,
  );
  const inputTokens = Math.min(
    inputTokenLimit ?? Infinity,
    contextWindow === undefined ? Infinity : contextWindow - outputTokens,
  );
  return {
    contextWindow: contextWindow ?? 0,
    plan,
    replyTokens,
    inputTokens,
    maxOutputTokens,
    imageInput: catalog?.input?.includes("image") !== false,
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
  recover: () => Promise<
    | Pick<
        ChatRequest,
        "history" | "system" | "systemWithoutTools" | "transformContext"
      >
    | undefined
  >;
  transformContext: AgentLoopConfig["transformContext"];
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
};

export function createChatModel(
  provider: StoredLlmProvider,
  modelId: string,
  requestedEffort: unknown,
  trajectory?: ChatTrajectory,
  sandboxEnabled = false,
) {
  const limits = chatModelLimits(
    provider,
    modelId,
    sandboxEnabled ? 32_768 : defaultReplyTokens,
  );
  const reasoningEffort = getReasoningOptions(
    provider.protocol,
    modelId,
  )?.levels.find((level) => level === requestedEffort);
  if (requestedEffort !== undefined && !reasoningEffort)
    bad("当前模型不支持所选思考强度");

  const { imageInput } = limits;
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
    maxTokens: limits.replyTokens,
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

  let turn: PiTurn | undefined;
  const summaries: (ChatTokenCounts | undefined)[] = [];

  async function summarize(
    system: string,
    user: string,
    maxTokens: number,
    compaction: NonNullable<TraceRecord["compaction"]>,
    signal?: AbortSignal,
  ) {
    const settle = trajectory?.auxiliary(
      "compacted",
      modelId,
      provider.id,
      system,
      user,
      compaction,
    );
    let counts: ChatTokenCounts | undefined;
    try {
      const output = await requestLlmMessages(provider, modelId, {
        system,
        messages: [{ role: "user", content: user }],
        requireComplete: true,
        onProviderError: (errorMessage) => {
          if (
            isContextOverflow(
              {
                ...assistantMessage(model, ""),
                stopReason: "error",
                errorMessage,
              },
              model.contextWindow,
            )
          )
            throw new HttpError(413, "摘要请求超出输入上限");
        },
        maxTokens,
        signal,
        maxOutputTokens: limits.maxOutputTokens,
        timeoutMs: chatTimeout,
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

  async function respond({
    prompt,
    images = [],
    history,
    system,
    systemWithoutTools,
    tools,
    requireAttachmentTools,
    recover,
    transformContext,
    signal,
    onDelta,
  }: ChatRequest) {
    const canRunSkills = tools.some((t) => t.name === "run_skill");
    const streams = createChatStreams(
      provider,
      model,
      reasoningEffort,
      Boolean(onDelta),
      turn
        ? (delta) => {
            turn?.thinking(delta);
            trajectory?.thinking(delta);
          }
        : trajectory?.thinking,
    );
    const timeout = AbortSignal.timeout(
      canRunSkills ? AI_CHAT_SANDBOX_TIMEOUT_MS : chatTimeout,
    );
    const toolRunSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let attemptedRecovery = false;
    const run = (withTools: boolean) =>
      runAgent({
        refreshableTools: ["read_plans", "read_history", "read_quit_summary"],
        model,
        prompt,
        images,
        history,
        onDelta,
        trajectory,
        turn,
        recover: async (reply) => {
          if (attemptedRecovery || !streams.overflow(reply)) return;
          attemptedRecovery = true;
          trajectory?.overflow();
          const next = await recover();
          if (!next) return;
          return {
            history: next.history,
            system: withTools ? next.system : next.systemWithoutTools,
            transformContext: withTools ? next.transformContext : undefined,
          };
        },
        requestOptions: {
          protocol: provider.protocol,
          tools: withTools,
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
      !attemptedRecovery &&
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
    if (result.reply && !result.text && streams.overflow(result.reply)) {
      trajectory?.overflow();
      throw new HttpError(
        400,
        "模型上下文已超限，请缩短消息或换用更大窗口的模型",
        "ai_failed",
      );
    }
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
    if (!text && reply.stopReason === "length")
      throw new HttpError(
        400,
        "模型已达到输出上限，未能完成回复。请降低思考强度或拆分请求",
        "ai_empty",
      );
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
    piModel: model,
    attachTurn(observer: PiTurn | undefined) {
      turn = observer;
    },
    plan: limits.plan,
    inputTokens: limits.inputTokens,
    prepareHistory,
    summarize,
    respond,
  };
}

export type ChatModel = ReturnType<typeof createChatModel>;
