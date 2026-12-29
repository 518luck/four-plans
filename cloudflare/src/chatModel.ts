import type { TransformContext } from "./agent/context";
import type { ChatTurn } from "./chatSessions/turn";
import type { TraceRecord } from "../../shared/trajectory";
import type { ChatTrajectory } from "./chatTrajectory";
import type { AgentTool, ImageContent, TextMessage } from "./agent/messages";
import {
  DEFAULT_COMPACTION_SETTINGS,
  compactionPlan,
} from "../../shared/chatWindow.mjs";
import { chatModelSpec } from "./modelWindows";
import {
  AI_CHAT_SANDBOX_TIMEOUT_MS,
  type ChatModelBinding,
  type ChatTokenCounts,
} from "../../shared/contracts";
import type { AgentRequest, AgentResult } from "./agent/loop";
import { requestChatText } from "./chatAuxiliary";
import { imageProjection } from "./chatSessions/images";
import { installLlm } from "./chatSessions/llm";
import { chatTimeout, createChatStreams } from "./chatStreams";
import { chatUsage } from "./chatUsage";
import { bad, HttpError } from "./domain";
import { fileKind } from "../../shared/chatAttachments.mjs";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import type { PendingFile } from "./chatAttachments";
import {
  llmOutputTokens,
  selectLlmProvider,
  type StoredLlmProvider,
} from "./llm";

const defaultReplyTokens = 2048;

export function chatModelLimits(
  provider: StoredLlmProvider,
  modelId: string,
  fallbackTokens = defaultReplyTokens,
) {
  const saved = provider.models.find(({ id }) => id === modelId);
  const {
    spec,
    contextWindow,
    maxTokens: declared,
    imageInput,
  } = chatModelSpec(provider.baseUrl, saved ?? { id: modelId });
  const { inputTokenLimit } = spec;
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
    imageInput,
    maxImages: spec.maxImages,
    maxImageDimension: spec.maxImageDimension,
  };
}

type ChatRequest = {
  turn?: ChatTurn;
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
  transformContext: TransformContext | undefined;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
};

// 入队前和实际发送时都校验本条消息，避免无法执行的追问卡住队首。
export function prepareChatInput(
  provider: StoredLlmProvider,
  modelId: string,
  files: PendingFile[],
  requestedEffort: unknown,
  sandboxEnabled = false,
) {
  const reasoning = getReasoningOptions(provider.protocol, modelId);
  const effort = reasoning?.levels.find((level) => level === requestedEffort);
  if (requestedEffort !== undefined && !effort)
    bad("当前模型不支持所选思考强度");
  const images = files.flatMap((file) =>
    fileKind(file.name) === "image"
      ? (file.images ?? []).map(({ data, mimeType }) => ({
          type: "image" as const,
          data,
          mimeType,
        }))
      : [],
  );
  const limits = chatModelLimits(
    provider,
    modelId,
    sandboxEnabled ? 32_768 : defaultReplyTokens,
  );
  if (images.length && !limits.imageInput)
    bad("当前模型不支持图片，请切换到视觉模型");
  if (limits.maxImages && images.length > limits.maxImages)
    bad(
      `当前模型每次请求最多支持 ${limits.maxImages} 张图片，请减少图片或更换模型`,
    );
  return {
    provider,
    modelId,
    limits,
    images,
    reasoningEffort: effort ?? reasoning?.defaultLevel,
  };
}

export function createChatModel(
  database: D1Database,
  sessionId: string,
  {
    provider,
    modelId,
    limits,
    reasoningEffort,
  }: ReturnType<typeof prepareChatInput>,
  trajectory?: ChatTrajectory,
  compression?: { binding: ChatModelBinding; providers: StoredLlmProvider[] },
) {
  const { imageInput } = limits;
  const model = {
    id: modelId,
    provider: provider.id,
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

  const summaries: (ChatTokenCounts | undefined)[] = [];

  // Only resolve a separate provider when history actually needs compression.
  function summaryModel() {
    const target = compression
      ? selectLlmProvider(compression.providers, compression.binding)
      : provider;
    const id = compression?.binding.model ?? modelId;
    const budget = compression ? chatModelLimits(target, id) : limits;
    return { inputTokens: budget.inputTokens, summarize };

    async function summarize(
      system: string,
      user: string,
      maxTokens: number,
      compaction: NonNullable<TraceRecord["compaction"]>,
      signal?: AbortSignal,
    ) {
      const settle = trajectory?.auxiliary(
        "compacted",
        id,
        target.id,
        system,
        user,
        compaction,
      );
      let counts: ChatTokenCounts | undefined;
      try {
        const output = await requestChatText(database, target, id, {
          sessionId,
          system,
          user,
          compaction: true,
          maxTokens,
          signal,
          maxOutputTokens: budget.maxOutputTokens,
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
  }

  function prepare({
    prompt,
    turn,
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
      sessionId,
      model,
      reasoningEffort,
      Boolean(onDelta),
    );
    const timeout = AbortSignal.timeout(
      canRunSkills ? AI_CHAT_SANDBOX_TIMEOUT_MS : chatTimeout,
    );
    const toolRunSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let attemptedRecovery = false;
    const options: AgentRequest = {
      refreshableTools: ["read_plans", "read_history", "read_quit_summary"],
      model,
      prompt,
      images,
      history,
      onDelta,
      trajectory,
      controller: turn?.controller,
      userImages: turn?.userImages,
      projectImages: imageProjection(model, limits, turn?.agent.ctx),
      recover: async (reply, withTools, overflow) => {
        if (attemptedRecovery || !streams.overflow(reply, overflow)) return;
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
        ...(reasoningEffort && { reasoningEffort }),
      },
      system,
      tools,
      transformContext,
      signal: toolRunSignal,
      async install(ctx) {
        const refresh = await installLlm(ctx, database, sessionId);
        await refresh(
          [provider],
          [{ providerId: provider.id, model: modelId }],
        );
      },
      transport: streams.transport,
      withoutTools(reply) {
        if (
          attemptedRecovery ||
          !streams.rejectedTools(reply.errorMessage ?? "")
        )
          return;
        if (requireAttachmentTools)
          throw new HttpError(
            400,
            "当前模型不支持附件工具，请更换模型",
            "invalid",
            {
              cause: streams.failure,
            },
          );
        return {
          system: systemWithoutTools,
        };
      },
    };
    return { options, result };
    function result(result: AgentResult) {
      if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
      if (timeout.aborted)
        throw new HttpError(400, "模型请求超时，请稍后重试", "ai_failed", {
          ...streams.diagnostics("timeout", timeout.reason),
          reason: "timeout",
        });
      if (result.reply && streams.overflow(result.reply, result.overflow)) {
        trajectory?.overflow();
        throw new HttpError(
          400,
          "模型上下文已超限，请缩短消息或换用更大窗口的模型",
          "ai_failed",
          streams.diagnostics(
            "context_overflow",
            result.cause,
            result.reply.errorMessage,
          ),
        );
      }
      if (streams.failure !== undefined) throw streams.failure;
      const { reply } = result;
      if (reply?.stopReason === "error")
        throw new HttpError(
          400,
          "模型接口无法完成请求",
          "ai_failed",
          streams.diagnostics(
            "provider_error",
            result.cause,
            reply.errorMessage,
          ),
        );
      if (
        !reply ||
        (reply.stopReason !== "stop" && reply.stopReason !== "length")
      )
        throw new HttpError(
          400,
          "模型未返回有效文本",
          "ai_empty",
          streams.diagnostics("incomplete_reply", result.cause),
        );
      let text = result.text.trim();
      if (!text && reply.stopReason === "length")
        throw new HttpError(
          400,
          "模型已达到输出上限，未能完成回复。请降低思考强度或拆分请求",
          "ai_empty",
          streams.diagnostics("length", result.cause),
        );
      if (!text)
        throw new HttpError(
          400,
          "模型未返回有效文本",
          "ai_empty",
          streams.diagnostics("empty_reply", result.cause),
        );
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
  }
  return {
    imageInput,
    modelId,
    plan: limits.plan,
    inputTokens: limits.inputTokens,
    prepareHistory,
    summaryModel,
    prepare,
  };
}

export type ChatModel = ReturnType<typeof createChatModel>;
