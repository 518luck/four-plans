import {
  runAgentLoop,
  type AgentTool,
  type StreamFn,
} from "@earendil-works/pi-agent-core";
import {
  contentText,
  createAssistantMessageEventStream,
  getCurrentSystemPrompt,
  type AssistantMessage,
  type Message,
  type Model,
  type StreamOptions,
} from "@earendil-works/pi-ai";
import { stream as streamAnthropic } from "@earendil-works/pi-ai/api/anthropic-messages";
import { stream as streamOpenAi } from "@earendil-works/pi-ai/api/openai-completions";
import type { AiChatMessage, ReasoningEffort } from "../../shared/contracts";
import {
  getReasoningOptions,
  isOpenAiReasoningModel,
} from "../../shared/llmEndpoint.mjs";
import { HttpError } from "./domain";
import {
  llmOutputTokens,
  normalizeAdviceEndpoint,
  requestLlmMessages,
  type StoredLlmProvider,
} from "./llm";

type TextMessage = Pick<AiChatMessage, "role" | "content">;
const replyTokens = 2048;

type ProviderToolError = { code?: string; param?: string };

function canRejectTools(status: number | undefined) {
  return status === 400 || status === 422 || status === 501;
}

function rejectsTools(message: string, error?: ProviderToolError) {
  const code = error?.code ?? "";
  const param = error?.param ?? "";
  return (
    /^(?:tools|tool_calling|tool_use|function_calling)_not_supported$/.test(code) ||
    (/^(?:unsupported_parameter|unknown_parameter|unsupported_value)$/.test(code) &&
      /^(?:tools?|tool_choice|functions?|function_call)\b/.test(param)) ||
    /不支持(?:使用|启用)?(?:工具调用|函数调用)|(?:工具调用|函数调用)不受支持/.test(message) ||
    (/\b(?:tools?|tool_choice|function calling)\b/i.test(message) &&
      /\b(?:unsupported(?:_parameter)?|not (?:yet )?supported|does not support|unrecognized|unknown|not (?:allowed|permitted|implemented))\b/i.test(
        message,
      ))
  );
}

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
    systemWithTools,
    history,
    prompt,
    limits,
    reasoningEffort,
    signal,
    onDelta,
    tools = [],
  }: {
    system: string;
    systemWithTools: string;
    history: TextMessage[];
    prompt: string;
    limits: ChatModelLimits;
    reasoningEffort?: ReasoningEffort;
    signal?: AbortSignal;
    onDelta?: (text: string) => void;
    tools?: AgentTool[];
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
  const messages: Message[] = history.map((message) =>
    message.role === "assistant"
      ? assistant(message.content)
      : { role: "user", content: message.content, timestamp },
  );

  let failure: unknown;
  // Keep text-only requests compatible with providers that use the existing adapter.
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

  let modelRequests = 0;
  let providerErrorStatus: number | undefined;
  let providerToolError: ProviderToolError | undefined;
  const endpoint = normalizeAdviceEndpoint(provider.baseUrl, provider.protocol);
  const timeout = AbortSignal.timeout(45_000);
  const toolRunSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const effort =
    reasoningEffort ??
    getReasoningOptions(provider.protocol, modelId)?.defaultLevel;
  const reasoningModel = isOpenAiReasoningModel(modelId);
  const deepSeek = modelId.startsWith("deepseek-");
  const streamWithTools: StreamFn = (_model, context, options) => {
    const toolChoice = ++modelRequests > 3 ? "none" : "auto";
    const streamOptions: StreamOptions = {
      apiKey: provider.apiKey,
      cacheRetention: "none",
      maxRetries: 0,
      maxTokens: llmOutputTokens(
        provider.protocol,
        modelId,
        replyTokens,
        limits.maxOutputTokens,
      ),
      signal: options?.signal,
      // Preserve the configured endpoint, including when it already contains the API path.
      fetch: async (input, init) => {
        const response = await fetch(
          input instanceof Request ? new Request(endpoint, input) : endpoint,
          init,
        );
        if (modelRequests === 1 && canRejectTools(response.status)) {
          const body = await response
            .clone()
            .json<{ error?: ProviderToolError }>()
            .catch(() => null);
          providerToolError = body?.error;
        }
        return response;
      },
      onResponse: ({ status }) => {
        if (status >= 400) {
          providerErrorStatus = status;
          failure = new HttpError(
            400,
            `模型接口返回错误（HTTP ${status}）`,
            "ai_failed",
          );
        }
      },
    };

    if (provider.protocol === "anthropic")
      return streamAnthropic(
        { ...model, api: "anthropic-messages", compat: undefined },
        context,
        {
          ...streamOptions,
          toolChoice,
          onPayload: (payload) =>
            effort
              ? { ...(payload as object), output_config: { effort } }
              : undefined,
        },
      );

    return streamOpenAi(
      {
        ...model,
        api: "openai-completions",
        reasoning:
          deepSeek || Boolean(effort && effort !== "none") || reasoningModel,
        compat: {
          maxTokensField: reasoningModel
            ? "max_completion_tokens"
            : "max_tokens",
          supportsDeveloperRole: reasoningModel,
          supportsStore: false,
          supportsUsageInStreaming: false,
          ...(deepSeek && {
            thinkingFormat: "deepseek",
            requiresReasoningContentOnAssistantMessages: true,
          }),
        },
      },
      context,
      {
        ...streamOptions,
        toolChoice,
        reasoningEffort: effort === "none" ? undefined : effort,
        onPayload: (payload) =>
          effort === "none" && reasoningModel
            ? { ...(payload as object), reasoning_effort: "none" }
            : undefined,
      },
    );
  };

  let visibleText = "";
  const run = (withTools: boolean) =>
    runAgentLoop(
      [{ role: "user", content: prompt, timestamp }],
      {
        messages: [
          {
            role: "system",
            content: withTools ? systemWithTools : system,
            timestamp,
          },
          ...messages,
        ],
        tools: withTools ? tools : [],
      },
      { model, convertToLlm: (messages) => messages },
      (event) => {
        if (
          event.type === "message_update" &&
          event.assistantMessageEvent.type === "text_delta"
        ) {
          visibleText += event.assistantMessageEvent.delta;
          onDelta?.(event.assistantMessageEvent.delta);
        }
      },
      tools.length ? toolRunSignal : signal,
      withTools ? streamWithTools : streamText,
    );
  let reply = (await run(Boolean(tools.length))).at(-1);
  // Retry only if the first request rejected tools before any reply or tool call.
  if (
    modelRequests === 1 &&
    !visibleText &&
    !toolRunSignal.aborted &&
    reply?.role === "assistant" &&
    reply.stopReason === "error" &&
    canRejectTools(providerErrorStatus) &&
    rejectsTools(reply.errorMessage ?? "", providerToolError)
  ) {
    failure = undefined;
    reply = (await run(false)).at(-1);
  }
  if (signal?.aborted) throw new HttpError(499, "已停止生成", "cancelled");
  if (tools.length && timeout.aborted)
    throw new HttpError(400, "模型请求超时，请稍后重试", "ai_failed");
  if (failure !== undefined) throw failure;
  if (reply?.role === "assistant" && reply.stopReason === "error")
    throw new HttpError(400, "模型接口无法完成请求", "ai_failed");
  if (
    reply?.role !== "assistant" ||
    (reply.stopReason !== "stop" && reply.stopReason !== "length")
  )
    throw new HttpError(400, "模型未返回有效文本", "ai_empty");
  const finalText = contentText(reply.content).trim();
  const text = (visibleText || finalText).trim();
  if (!text || (reply.stopReason === "length" && !finalText))
    throw new HttpError(400, "模型未返回有效文本", "ai_empty");
  if (reply.stopReason === "length") {
    const notice = "\n\n（已达到输出上限，回复可能不完整。）";
    onDelta?.(notice);
    return text + notice;
  }
  return text;
}
