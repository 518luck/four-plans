import type { ChatModelBinding, ChatTokenCounts } from "../../shared/contracts";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import type { ChatTrajectory } from "./chatTrajectory";
import { HttpError } from "./domain";
import { logger } from "../../shared/logger";
import { httpErrorFields } from "./http";
import { chatTextTokens } from "./agent/context";
import { requestChatText } from "./chatAuxiliary";
import { chatModelLimits } from "./chatModel";
import { requireLlmProvider, type StoredLlmProvider } from "./llm";

export async function generateChatTitle(
  db: D1Database,
  sessionId: string,
  provider: StoredLlmProvider,
  model: string,
  binding: ChatModelBinding | undefined,
  instruction: string,
  question: string,
  answer: string,
  trace: ChatTrajectory | undefined,
  signal?: AbortSignal,
) {
  const user = JSON.stringify({ question, answer });
  const settle = trace?.auxiliary(
    "generate_title",
    binding?.model ?? model,
    binding?.providerId ?? provider.id,
    instruction,
    user,
  );
  let usage: ChatTokenCounts | undefined;
  try {
    if (
      binding &&
      (binding.providerId !== provider.id || binding.model !== model)
    ) {
      provider = await requireLlmProvider(db, binding);
      model = binding.model;
    }
    const limits = chatModelLimits(provider, model);
    if (chatTextTokens(instruction, user) > limits.inputTokens)
      throw new HttpError(400, "首轮问答超出标题模型的输入上限", "invalid", {
        reason: "context_overflow",
      });
    const result = await requestChatText(db, provider, model, {
      sessionId,
      system: instruction,
      onOptions: settle?.options,
      user,
      privateInputs: [question, answer],
      reasoningEffort:
        model.startsWith("deepseek-") &&
        getReasoningOptions(provider.protocol, model)?.levels.includes("none")
          ? "none"
          : undefined,
      maxTokens: 96,
      maxOutputTokens: limits.maxOutputTokens,
      timeoutMs: 8_000,
      signal,
      onUsage: (counts) => {
        usage = counts;
      },
    });
    const line = result
      .split(/[\r\n]/, 1)[0]
      .replace(/^(?:标题[：:]\s*)?["“「]*/u, "")
      .replace(/["”」。！？!?]+$/u, "")
      .trim();
    if (!line)
      throw new HttpError(400, "模型未返回有效标题", "invalid", {
        reason: "empty_title",
      });
    const title = [...line].slice(0, 24).join("");
    settle?.(title, usage);
    return { title, usage };
  } catch (error) {
    settle?.(undefined, usage, error);
    if (!signal?.aborted)
      logger.warn({
        event: "chat.title_failed",
        sessionId,
        ...httpErrorFields(error),
      });
    return { usage };
  }
}
