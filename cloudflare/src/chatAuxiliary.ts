import { Context } from "@deepseek-ai/cordis";
import {
  CONTEXT_WINDOW_EXCEEDED_CODE,
  ReasoningEffortId,
} from "@deepseek-ai/dsh-llm";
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
    user: string;
    system: string;
    requireComplete?: boolean;
    timeoutMs: number;
    maxTokens: number;
    maxOutputTokens: number;
    reasoningEffort?: ReasoningEffort;
    signal?: AbortSignal;
    onOptions?: (options: Record<string, string | number | boolean>) => void;
    onUsage: (counts: ChatTokenCounts | undefined) => void;
  },
) {
  const ctx = new Context();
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
    { id: model, contextWindow: contextWindow ?? 0 },
    effort,
    false,
    options.onOptions,
  );
  try {
    const refresh = await installLlm(ctx, db);
    await refresh([provider], [{ providerId: provider.id, model }]);
    ctx.on(
      "llm-pi-ai/request-fetch",
      (_provider, _ref, _options, next) => {
        const fetcher = next();
        if (!fetcher) throw new Error("模型供应商已变更");
        return streams.transport(fetcher, undefined, maxTokens);
      },
      { prepend: true },
    );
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
      if (chunk.type === "usage") {
        const u = chunk.usage;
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
      if (chunk.type !== "finish") continue;
      if (signal.aborted) break;
      if (chunk.reason.kind === "error" || chunk.reason.kind === "aborted") {
        if (chunk.reason.failure.code === CONTEXT_WINDOW_EXCEEDED_CODE)
          throw new HttpError(413, "摘要请求超出输入上限");
        throw (
          streams.failure ??
          new HttpError(400, "模型未返回有效文本", "ai_empty")
        );
      }
      if (options.requireComplete && chunk.reason.kind === "max-tokens")
        throw new HttpError(400, "模型输出达到上限，摘要不完整", "ai_failed");
      if (answer.trim()) return answer.trim();
    }
    if (options.signal?.aborted)
      throw new HttpError(499, "已停止生成", "cancelled");
    if (timeout.aborted)
      throw new HttpError(400, "模型请求超时，请稍后重试", "ai_failed");
    throw new HttpError(400, "模型未返回有效文本", "ai_empty");
  } finally {
    await ctx.fiber.dispose();
  }
}
