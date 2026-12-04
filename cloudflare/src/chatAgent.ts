import { runAgentLoop, type StreamFn } from "@earendil-works/pi-agent-core";
import {
  contentText,
  createAssistantMessageEventStream,
  getCurrentSystemPrompt,
  type AssistantMessage,
  type Message,
  type Model,
} from "@earendil-works/pi-ai";
import type { AiChatMessage, ReasoningEffort } from "../../shared/contracts";
import { HttpError } from "./domain";
import {
  llmOutputTokens,
  requestLlmMessages,
  type StoredLlmProvider,
} from "./llm";

type TextMessage = Pick<AiChatMessage, "role" | "content">;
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

export type ChatModelLimits = ReturnType<typeof chatModelLimits>;

export async function runChatAgent(
  provider: StoredLlmProvider,
  modelId: string,
  {
    system,
    history,
    prompt,
    limits,
    reasoningEffort,
    signal,
    onDelta,
  }: {
    system: string;
    history: TextMessage[];
    prompt: string;
    limits: ChatModelLimits;
    reasoningEffort?: ReasoningEffort;
    signal?: AbortSignal;
    onDelta?: (text: string) => void;
  },
): Promise<string> {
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
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: limits.contextWindow,
    maxTokens: replyTokens,
  };
  const timestamp = Date.now();
  const assistant = (text: string): AssistantMessage => ({
    role: "assistant",
    content: [{ type: "text", text }],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: { ...model.cost, totalTokens: 0, cost: { ...model.cost, total: 0 } },
    stopReason: "stop",
    timestamp,
  });
  const messages: Message[] = [
    { role: "system", content: system, timestamp },
    ...history.map((message) =>
      message.role === "assistant"
        ? assistant(message.content)
        : { role: "user" as const, content: message.content, timestamp },
    ),
  ];

  let failure: unknown;
  // Adapt Pi's transcript and stream to the existing text endpoints. This path registers no tools.
  const streamText: StreamFn = (activeModel, context, options) => {
    const stream = createAssistantMessageEventStream();
    const pending: AssistantMessage = {
      ...assistant(""),
      stopReason: "pending",
    };
    const conversation = context.messages.flatMap((message): TextMessage[] =>
      message.role === "user" || message.role === "assistant"
        ? [{ role: message.role, content: contentText(message.content) }]
        : [],
    );
    let streamedText = "";
    stream.push({ type: "start", partial: { ...pending, content: [] } });
    if (onDelta)
      stream.push({ type: "text_start", contentIndex: 0, partial: pending });
    void requestLlmMessages(provider, activeModel.id, {
      system: getCurrentSystemPrompt(context.messages),
      messages: conversation,
      maxTokens: activeModel.maxTokens,
      maxOutputTokens: limits.maxOutputTokens,
      reasoningEffort,
      timeoutMs: 45000,
      signal: options?.signal,
      onDelta:
        onDelta &&
        ((delta) => {
          streamedText += delta;
          stream.push({
            type: "text_delta",
            contentIndex: 0,
            delta,
            partial: { ...assistant(streamedText), stopReason: "pending" },
          });
        }),
    }).then(
      (reply) => {
        const message = assistant(reply);
        if (onDelta)
          stream.push({
            type: "text_end",
            contentIndex: 0,
            content: reply,
            partial: message,
          });
        stream.push({ type: "done", reason: "stop", message });
      },
      (error: unknown) => {
        failure = error;
        const reason = options?.signal?.aborted ? "aborted" : "error";
        stream.push({
          type: "error",
          reason,
          error: { ...pending, stopReason: reason },
        });
      },
    );
    return stream;
  };

  const turn = await runAgentLoop(
    [{ role: "user", content: prompt, timestamp }],
    { messages, tools: [] },
    { model, convertToLlm: (messages) => messages },
    (event) => {
      if (
        event.type === "message_update" &&
        event.assistantMessageEvent.type === "text_delta"
      )
        onDelta?.(event.assistantMessageEvent.delta);
    },
    signal,
    streamText,
  );
  if (failure !== undefined) throw failure;
  const reply = turn.at(-1);
  if (reply?.role !== "assistant" || reply.stopReason !== "stop")
    throw new HttpError(400, "模型未返回有效文本", "ai_empty");
  return contentText(reply.content);
}
