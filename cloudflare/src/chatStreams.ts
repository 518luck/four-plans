import type { StreamFn } from "@earendil-works/pi-agent-core";
import {
  contentText,
  createAssistantMessageEventStream,
  getCurrentSystemPrompt,
  getCurrentTools,
  isContextOverflow,
  type AssistantMessage,
  type Model,
  type StreamOptions,
} from "@earendil-works/pi-ai";
import { stream as streamAnthropic } from "@earendil-works/pi-ai/api/anthropic-messages";
import { stream as streamOpenAi } from "@earendil-works/pi-ai/api/openai-completions";
import type { ChatTokenCounts, ReasoningEffort } from "../../shared/contracts";
import {
  getReasoningOptions,
  isOpenAiReasoningModel,
} from "../../shared/llmEndpoint.mjs";
import { assistantMessage, type TextMessage } from "./agent/messages";
import { HttpError } from "./domain";
import {
  openAiCompatibility,
  normalizeAdviceEndpoint,
  requestLlmMessages,
  type StoredLlmProvider,
} from "./llm";

export const chatTimeout = 45_000;

type ProviderToolError = { code?: string; param?: string };

function canRejectTools(status: number | undefined) {
  return status === 400 || status === 422 || status === 501;
}

function rejectsTools(message: string, error?: ProviderToolError) {
  const code = error?.code ?? "";
  const param = error?.param ?? "";
  return (
    /^(?:tools|tool_calling|tool_use|function_calling)_not_supported$/.test(
      code,
    ) ||
    (/^(?:unsupported_parameter|unknown_parameter|unsupported_value)$/.test(
      code,
    ) &&
      /^(?:tools?|tool_choice|functions?|function_call)\b/.test(param)) ||
    /不支持(?:使用|启用)?(?:工具调用|函数调用)|(?:工具调用|函数调用)不受支持/.test(
      message,
    ) ||
    (/\b(?:tools?|tool_choice|function calling)\b/i.test(message) &&
      /\b(?:unsupported(?:_parameter)?|not (?:yet )?supported|does not support|unrecognized|unknown|not (?:allowed|permitted|implemented))\b/i.test(
        message,
      ))
  );
}

export function createChatStreams(
  provider: StoredLlmProvider,
  model: Model<"anthropic-messages" | "openai-completions">,
  reasoningEffort: ReasoningEffort | undefined,
  streaming: boolean,
) {
  const modelId = model.id;
  let failure: unknown;
  let errorMessage: string | undefined;
  const streamText: StreamFn = (activeModel, context, options) => {
    // A text retry supersedes the rejected tool request.
    providerErrorStatus = undefined;
    failure = undefined;
    errorMessage = undefined;
    const assistant = (text: string) => assistantMessage(activeModel, text);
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
    let usage: ChatTokenCounts | undefined;
    let stopReason: "stop" | "length" = "stop";
    let streamedText = "";
    let thinking = "";
    stream.push({ type: "start", partial: { ...pending, content: [] } });

    void requestLlmMessages(provider, activeModel.id, {
      system: getCurrentSystemPrompt(context.messages),
      messages: conversation,
      // This budget already includes reasoning, so cap the text adapter at the same value.
      maxTokens: activeModel.maxTokens,
      maxOutputTokens: activeModel.maxTokens,
      reasoningEffort,
      timeoutMs: chatTimeout,
      signal: options?.signal,
      onThinking: (delta) => {
        if (!thinking)
          stream.push({
            type: "thinking_start",
            contentIndex: 0,
            partial: pending,
          });
        thinking += delta;
        stream.push({
          type: "thinking_delta",
          contentIndex: 0,
          delta,
          partial: { ...pending, content: [{ type: "thinking", thinking }] },
        });
      },
      onProviderError: (message) => {
        errorMessage = message;
      },
      onUsage: (value, reason) => {
        usage = value;
        stopReason = reason;
      },
      onDelta: streaming
        ? (delta) => {
            if (!streamedText)
              stream.push({
                type: "text_start",
                contentIndex: thinking ? 1 : 0,
                partial: pending,
              });
            streamedText += delta;
            stream.push({
              type: "text_delta",
              contentIndex: thinking ? 1 : 0,
              delta,
              partial: { ...assistant(streamedText), stopReason: "pending" },
            });
          }
        : undefined,
    }).then(complete, (error: unknown) => {
      // Let DSH classify silent overflow before treating a completed response as empty.
      if (
        error instanceof HttpError &&
        error.code === "ai_empty" &&
        !errorMessage
      )
        return complete("");
      failure = error;
      const reason = options?.signal?.aborted ? "aborted" : "error";
      stream.push({
        type: "error",
        reason,
        error: {
          ...pending,
          stopReason: reason,
          ...(error instanceof HttpError && { errorMessage: error.code }),
        },
      });
    });
    function complete(reply: string) {
      const message = assistant(reply);
      message.stopReason = stopReason;
      if (usage) Object.assign(message.usage, usage);
      if (thinking) {
        message.content.unshift({ type: "thinking", thinking });
        stream.push({
          type: "thinking_end",
          contentIndex: 0,
          content: thinking,
          partial: message,
        });
      }
      if (streaming)
        stream.push({
          type: "text_end",
          contentIndex: thinking ? 1 : 0,
          content: reply,
          partial: message,
        });
      stream.push({ type: "done", reason: stopReason, message });
    }
    return stream;
  };

  let modelRequests = 0;
  let providerErrorStatus: number | undefined;
  let providerToolError: ProviderToolError | undefined;
  const endpoint = normalizeAdviceEndpoint(provider.baseUrl, provider.protocol);
  const effort =
    reasoningEffort ??
    getReasoningOptions(provider.protocol, modelId)?.defaultLevel;
  const reasoningModel = isOpenAiReasoningModel(modelId);
  const deepSeek = modelId.startsWith("deepseek-");
  const streamPi: StreamFn = (activeModel, context, options) => {
    modelRequests++;
    providerErrorStatus = undefined;
    failure = undefined;
    errorMessage = undefined;
    const hasImages = context.messages.some(
      (m) =>
        Array.isArray(m.content) && m.content.some((b) => b.type === "image"),
    );
    const toolChoice = getCurrentTools(context.messages).length
      ? "auto"
      : undefined;
    const streamOptions: StreamOptions = {
      apiKey: provider.apiKey,
      cacheRetention: "none",
      maxRetries: 0,
      maxTokens: activeModel.maxTokens,
      signal: options?.signal,
      // Preserve the configured endpoint, including when it already contains the API path.
      fetch: async (input, init) => {
        const response = await fetch(
          input instanceof Request ? new Request(endpoint, input) : endpoint,
          init,
        );
        if (response.status === 413) errorMessage = "413";
        if (canRejectTools(response.status)) {
          const body = await response
            .clone()
            .json<{ error?: ProviderToolError }>()
            .catch(() => null);
          providerToolError = body?.error;
          if (body?.error && response.status !== 501)
            errorMessage = JSON.stringify(body.error);
        }
        return response;
      },
      onResponse: ({ status }) => {
        if (status >= 400) {
          providerErrorStatus = status;
          failure = new HttpError(
            400,
            hasImages && (status === 400 || status === 422)
              ? "模型未接受图片，请检查图片或更换支持视觉的模型"
              : `模型接口返回错误（HTTP ${status}）`,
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
        compat: openAiCompatibility(modelId),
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

  return {
    streamText,
    streamPi,
    overflow(reply: AssistantMessage, overflow: boolean) {
      if (providerErrorStatus && ![400, 413, 422].includes(providerErrorStatus))
        return false;
      return (
        overflow ||
        (!!errorMessage &&
          isContextOverflow({ ...reply, errorMessage }, model.contextWindow))
      );
    },
    rejectedTools(message: string) {
      return (
        modelRequests === 1 &&
        canRejectTools(providerErrorStatus) &&
        rejectsTools(message, providerToolError)
      );
    },
    get failure() {
      return failure;
    },
  };
}
