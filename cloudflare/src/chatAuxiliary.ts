import { Context } from "@deepseek-ai/cordis";
import {
  CONTEXT_WINDOW_EXCEEDED_CODE,
  ReasoningEffortId,
  createSystemMessage,
  createUserMessage,
  LlmError,
  type TokenUsage,
} from "@deepseek-ai/dsh-llm";
import { summarizeWithLlm } from "@deepseek-ai/dsh-compaction-basic";
import { extractTextContent } from "@deepseek-ai/dsh-llm/message";
import { transientAgent } from "./agent/runtime";
import { chatTextTokens } from "./agent/context";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { installLlm } from "./chatSessions/llm";
import { createChatStreams } from "./chatStreams";
import { chatModelSpec } from "./modelWindows";
import type { ChatTokenCounts, ReasoningEffort } from "../../shared/contracts";
import { llmOutputTokens, type StoredLlmProvider } from "./llm";
import { HttpError } from "./domain";

// A title may use a separate model. Keep auxiliary prompts, tools and output
// outside the conversation and dispose the one-shot provider registry on exit.
export async function requestChatText(
  db: D1Database,
  provider: StoredLlmProvider,
  model: string,
  options: {
    sessionId: string;
    user: string;
    system: string;
    compaction?: boolean;
    requireComplete?: boolean;
    timeoutMs: number;
    maxTokens: number;
    maxOutputTokens: number;
    reasoningEffort?: ReasoningEffort;
    signal?: AbortSignal;
    onOptions?: (options: Record<string, string | number | boolean>) => void;
    privateInputs?: readonly string[];
    onUsage: (counts: ChatTokenCounts | undefined) => void;
  },
) {
  const timeout = AbortSignal.timeout(options.timeoutMs);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  const effort =
    options.reasoningEffort ??
    getReasoningOptions(provider.protocol, model)?.defaultLevel;
  const maxTokens = llmOutputTokens(
    provider.protocol,
    model,
    options.maxTokens,
    options.maxOutputTokens,
  );
  const { contextWindow } = chatModelSpec(
    provider.baseUrl,
    provider.models.find((m) => m.id === model) ?? { id: model },
  );
  const streams = createChatStreams(
    provider,
    options.sessionId,
    { id: model, contextWindow: contextWindow ?? 0 },
    effort,
    false,
    options.onOptions,
    [options.system, options.user, ...(options.privateInputs ?? [])],
  );
  function checkOverflow(code?: string, cause?: unknown) {
    if (streams.overflow(undefined, code === CONTEXT_WINDOW_EXCEEDED_CODE))
      throw new HttpError(
        413,
        options.compaction ? "摘要请求超出输入上限" : "模型请求超出输入上限",
        "invalid",
        streams.diagnostics("context_overflow", cause),
      );
  }
  function recordUsage(u: TokenUsage) {
    options.onUsage(
      u.totalTokens
        ? {
            input: u.inputTokens,
            output: u.outputTokens,
            cacheRead: u.cacheReadTokens ?? 0,
            cacheWrite: u.cacheWriteTokens ?? 0,
            totalTokens: u.totalTokens,
          }
        : undefined,
    );
  }
  async function install(ctx: Context) {
    const refresh = await installLlm(ctx, db, options.sessionId);
    await refresh([provider], [{ providerId: provider.id, model }]);
    // DSH rejects truncated summaries after the provider has reported usage.
    ctx.on("llm/stream", async function* (_, next) {
      for await (const chunk of next()) {
        if (chunk.type === "usage") recordUsage(chunk.usage);
        yield chunk;
      }
    });
    ctx.on(
      "llm-pi-ai/request-fetch",
      (_provider, _ref, _options, next) => {
        const fetcher = next();
        if (!fetcher) throw new Error("模型供应商已变更");
        return streams.transport(fetcher, undefined, maxTokens);
      },
      { prepend: true },
    );
  }
  if (options.compaction) {
    const runtime = await transientAgent(provider.id, model, signal, install);
    try {
      const result = await summarizeWithLlm(
        runtime.agent.ctx,
        {
          summarizationProvider: provider.id,
          summarizationModel: model,
          maxTokens,
          minSummaryTokens: Math.min(512, maxTokens),
        },
        {
          inputTokens: chatTextTokens(options.system, options.user),
          messages: [
            createSystemMessage(options.system),
            createUserMessage({
              source: { kind: "user" },
              content: [{ type: "text", text: options.user }],
            }),
          ],
        },
        runtime.agent,
        undefined,
        signal,
      );
      return extractTextContent(result.summary).trim();
    } catch (error) {
      if (options.signal?.aborted)
        throw new HttpError(499, "已停止生成", "cancelled");
      if (timeout.aborted)
        throw new HttpError(400, "模型请求超时，请稍后重试", "ai_failed", {
          ...streams.diagnostics("timeout", error),
          reason: "timeout",
        });
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "COMPACTION_SUMMARY_TOO_LARGE"
      )
        throw new HttpError(
          413,
          "摘要请求超出输入上限",
          "invalid",
          streams.diagnostics("context_overflow", error),
        );
      checkOverflow(error instanceof LlmError ? error.code : undefined, error);
      throw (
        streams.failure ??
        new HttpError(
          400,
          "模型未返回完整摘要",
          "ai_failed",
          streams.diagnostics("incomplete_summary", error),
        )
      );
    } finally {
      await runtime.close();
    }
  }
  const ctx = new Context();
  try {
    await install(ctx);
    const chunks = ctx.llm.stream({
      provider: provider.id,
      model,
      signal,
      system: options.system,
      maxTokens,
      ...(effort && {
        reasoningEffort: ReasoningEffortId(effort === "none" ? "off" : effort),
      }),
      messages: [
        { role: "user", content: [{ type: "text", text: options.user }] },
      ],
    });
    let answer = "";
    for await (const chunk of chunks) {
      if (chunk.type === "block-end" && chunk.block.type === "text")
        answer += chunk.block.text;
      if (chunk.type !== "finish") continue;
      if (signal.aborted) break;
      if (chunk.reason.kind === "error" || chunk.reason.kind === "aborted") {
        checkOverflow(chunk.reason.failure.code);
        throw (
          streams.failure ??
          new HttpError(
            400,
            "模型未返回有效文本",
            "ai_empty",
            streams.diagnostics(
              "provider_error",
              undefined,
              chunk.reason.failure.message,
            ),
          )
        );
      }
      if (options.requireComplete && chunk.reason.kind !== "stop")
        throw new HttpError(
          400,
          "模型未完整返回内容，请缩小修改范围后重试",
          "ai_failed",
          streams.diagnostics("incomplete_reply"),
        );
      if (answer.trim()) return answer.trim();
    }
    if (options.signal?.aborted)
      throw new HttpError(499, "已停止生成", "cancelled");
    if (timeout.aborted)
      throw new HttpError(400, "模型请求超时，请稍后重试", "ai_failed", {
        ...streams.diagnostics("timeout", timeout.reason),
        reason: "timeout",
      });
    throw new HttpError(
      400,
      "模型未返回有效文本",
      "ai_empty",
      streams.diagnostics("empty_reply"),
    );
  } finally {
    await ctx.fiber.dispose();
  }
}
