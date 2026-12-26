import { createParser, type EventSourceMessage } from "eventsource-parser";
import { mapStopReason } from "@deepseek-ai/dsh-llm-pi-ai";
import {
  CONTEXT_WINDOW_EXCEEDED_CODE,
  isContextWindowExceededError,
} from "@deepseek-ai/dsh-llm";
import type { AssistantMessage } from "./agent/stream";
import type { TurnContext } from "./agent/messages";
import type { ReasoningEffort } from "../../shared/contracts";
import { isOpenAiReasoningModel } from "../../shared/llmEndpoint.mjs";
import { HttpError } from "./domain";
import { providerSecrets } from "./llmHeaders";
import { upstreamDetails } from "./upstream";
import { redactLogText } from "../../shared/logger";
import { joinTextBlocks, type StoredLlmProvider } from "./llm";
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
  sessionId: string,
  model: { id: string; contextWindow: number },
  reasoningEffort: ReasoningEffort | undefined,
  streaming: boolean,
  onOptions?: (options: Record<string, string | number | boolean>) => void,
  privateInputs: readonly string[] = [],
) {
  const modelId = model.id;
  let failure: HttpError | undefined;
  let upstream: ReturnType<typeof upstreamDetails> | undefined;
  let secrets: readonly string[] = [];
  let lastResponse: Response | undefined;
  let transportError: { reason: string; cause: unknown } | undefined;
  let errorMessage: string | undefined;

  let modelRequests = 0;
  let providerToolError: ProviderToolError | undefined;
  const anthropic = provider.protocol === "anthropic";
  const effort = reasoningEffort;
  function transport(
    send: typeof fetch,
    context: TurnContext | undefined,
    maxTokens: number,
  ): typeof fetch {
    const images = context?.messages.some(
      (m) => m.images?.length || m.content.some((b) => b.type === "image"),
    );
    const plain = !context || (!context.tools.length && !images);
    return async (input, init) => {
      modelRequests++;
      upstream = undefined;
      lastResponse = undefined;
      secrets = [
        ...providerSecrets(provider, sessionId),
        ...privateInputs,
        ...(context?.messages.flatMap((message) =>
          message.content.flatMap((part) =>
            part.type === "text" ? [part.text] : [],
          ),
        ) ?? []),
      ];
      transportError = undefined;
      failure = errorMessage = providerToolError = undefined;
      // Avoid a second copy of image data for ordinary SDK requests.
      if (
        (plain && (!streaming || modelId.startsWith("deepseek-"))) ||
        (anthropic && (plain || effort)) ||
        effort === "none" ||
        (model.contextWindow > 0 && model.contextWindow <= 4096)
      ) {
        const req = new Request(input, init);
        const body = await req.json<Record<string, unknown>>();
        if (plain && modelId.startsWith("deepseek-") && effort !== "none")
          delete body.thinking;
        if (plain && !streaming) {
          delete body.stream;
          delete body.stream_options;
        }
        if (model.contextWindow > 0 && model.contextWindow <= 4096)
          body[
            "max_completion_tokens" in body
              ? "max_completion_tokens"
              : "max_tokens"
          ] = maxTokens;
        if (plain)
          for (const msg of body.messages as { content: unknown }[]) {
            if (
              Array.isArray(msg.content) &&
              msg.content.length === 1 &&
              msg.content[0].type === "text"
            )
              msg.content = msg.content[0].text;
          }
        if (anthropic) {
          if (effort) body.output_config = { effort };
        } else if (effort === "none" && isOpenAiReasoningModel(modelId))
          body.reasoning_effort = "none";
        if (onOptions) {
          const reported: Record<string, string | number | boolean> = {
            protocol: provider.protocol,
            stream: !!body.stream,
          };
          for (const field of [
            "max_tokens",
            "max_completion_tokens",
            "reasoning_effort",
          ]) {
            const value = body[field];
            if (typeof value === "number" || typeof value === "string")
              reported[field] = value;
          }
          if (anthropic && effort) reported.effort = effort;
          if (body.thinking)
            reported.thinking = (body.thinking as { type: string }).type;
          onOptions(reported);
        }
        input = req.url;
        init = {
          ...init,
          method: req.method,
          headers: req.headers,
          signal: req.signal,
          body: JSON.stringify(body),
        };
      }
      // The SDK converts transport failures to messages. Keep the exception
      // for the last attempt without logging intermediate retries.
      let response: Response;
      try {
        response = await send(input, init);
      } catch (cause) {
        transportError = { reason: "request_failed", cause };
        throw cause;
      }
      lastResponse = response;
      if (!response.ok) {
        // The SDK still needs the original response. Parse its error envelope
        // before redaction so masking never changes overflow or retry behavior.
        let body: string | undefined;
        let readError: unknown;
        try {
          body = await response.clone().text();
        } catch (cause) {
          readError = cause;
        }
        upstream = upstreamDetails(response, body, secrets);
        if (response.status === 413) errorMessage = "413";
        if (body && canRejectTools(response.status)) {
          try {
            providerToolError = JSON.parse(body)?.error;
          } catch {
            // Plain text is also a valid error response, retained above.
          }
          if (providerToolError && response.status !== 501)
            errorMessage = JSON.stringify(providerToolError);
        }
        failure = new HttpError(
          400,
          images && (response.status === 400 || response.status === 422)
            ? "模型未接受图片，请检查图片或更换支持视觉的模型"
            : `模型接口返回错误（HTTP ${response.status}）`,
          "ai_failed",
          { ...upstream, reason: "http_error", cause: readError, secrets },
        );
        return response;
      }
      // Only capture the failed event, never the surrounding answer stream.
      function report(message: string, body: string = message) {
        errorMessage = message;
        upstream = upstreamDetails(response, body, secrets);
      }
      if (response.headers.get("content-type")?.includes("application/json")) {
        try {
          return await asEvents(response, anthropic, report);
        } catch (cause) {
          transportError = {
            reason:
              cause instanceof SyntaxError
                ? "invalid_json"
                : "invalid_response",
            cause,
          };
          throw cause;
        }
      }
      if (response.body)
        return completionStream(
          response,
          response.body,
          anthropic,
          plain,
          report,
        );
      return response;
    };
  }
  return {
    transport,
    overflow(reply: AssistantMessage | undefined, overflow: boolean) {
      const providerErrorStatus = failure?.upstreamStatus;
      if (providerErrorStatus && ![400, 413, 422].includes(providerErrorStatus))
        return false;
      if (overflow || providerErrorStatus === 413) return true;
      if (!errorMessage) return false;
      // The DSH summarizer only exposes the failure, not the assistant message.
      if (!reply) return isContextWindowExceededError(errorMessage);
      const reason = mapStopReason(
        { ...reply, errorMessage },
        model.contextWindow,
      );
      return (
        reason.kind === "error" &&
        reason.failure.code === CONTEXT_WINDOW_EXCEEDED_CODE
      );
    },
    rejectedTools(message: string) {
      return (
        modelRequests === 1 &&
        canRejectTools(failure?.upstreamStatus) &&
        rejectsTools(message, providerToolError)
      );
    },
    diagnostics(reason: string, cause?: unknown, sdkMessage?: string) {
      return {
        ...(upstream ??
          (lastResponse && upstreamDetails(lastResponse, undefined, secrets))),
        ...(!upstream?.upstreamBody &&
          !transportError &&
          sdkMessage && {
            upstreamBody: redactLogText(sdkMessage, secrets),
          }),
        reason,
        cause: failure?.cause ?? cause,
        secrets,
        ...transportError,
      };
    },
    get failure() {
      return failure;
    },
  };
}

function frame(data: object, event?: string) {
  return (
    (event ? "event: " + event + "\n" : "") +
    "data: " +
    JSON.stringify(data) +
    "\n\n"
  );
}

function toolInputDelta(input: unknown) {
  return {
    type: "input_json_delta",
    partial_json: JSON.stringify(input ?? {}),
  };
}

// The SDK consumes provider events. Some endpoints return one JSON message
// even when tools are enabled and the SDK requested a stream.
async function asEvents(
  response: Response,
  anthropic: boolean,
  report: (message: string, body?: string) => void,
) {
  const body = await response.text();
  let result: {
    error?: unknown;
    id?: string;
    model?: string;
    usage?: unknown;
    stop_reason?: string;
    content?: {
      type: string;
      text?: string;
      thinking?: string;
      input?: unknown;
    }[];
    choices?: {
      message?: { content?: unknown };
      finish_reason?: string;
      usage?: unknown;
    }[];
  };
  try {
    result = JSON.parse(body);
  } catch (error) {
    report("", body);
    throw error;
  }
  const events: string[] = [];
  function push(data: object, event?: string) {
    events.push(frame(data, event));
  }
  if (result.error) {
    report(JSON.stringify(result.error), body);
    push({ error: result.error }, "error");
  } else if (anthropic) {
    push(
      {
        type: "message_start",
        message: { ...result, usage: result.usage ?? {}, content: [] },
      },
      "message_start",
    );
    for (const [index, part] of (result.content ?? []).entries()) {
      push(
        {
          type: "content_block_start",
          index,
          content_block:
            part.type === "tool_use"
              ? { ...part, input: {} }
              : { ...part, text: "", thinking: "" },
        },
        "content_block_start",
      );
      const delta =
        part.type === "tool_use"
          ? toolInputDelta(part.input)
          : part.type === "thinking"
            ? { type: "thinking_delta", thinking: part.thinking }
            : { type: "text_delta", text: part.text };
      push(
        { type: "content_block_delta", index, delta },
        "content_block_delta",
      );
      push({ type: "content_block_stop", index }, "content_block_stop");
    }
    push(
      {
        type: "message_delta",
        delta: { stop_reason: result.stop_reason ?? "end_turn" },
        usage: result.usage ?? {},
      },
      "message_delta",
    );
    push({ type: "message_stop" }, "message_stop");
  } else {
    const first = result.choices?.[0];
    const delta = first?.message ?? {};
    if (Array.isArray(delta.content))
      delta.content = joinTextBlocks(delta.content);
    push({
      id: result.id,
      model: result.model,
      choices: [
        {
          index: 0,
          delta,
          finish_reason: first?.finish_reason ?? "stop",
        },
      ],
      usage: result.usage ?? first?.usage,
    });
    events.push("data: [DONE]\n\n");
  }
  return new Response(events.join(""), {
    headers: { "Content-Type": "text/event-stream" },
  });
}

// Preserve the SDK's framing and error handling. Some text endpoints only
// send [DONE], or include their first text on a block start instead of a delta.
function completionStream(
  response: Response,
  body: ReadableStream<Uint8Array>,
  anthropic: boolean,
  plain: boolean,
  report: (message: string) => void,
) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let finished = false;
  const initialInputs = new Map<number, object>();
  function normalize({ event: name, data }: EventSourceMessage) {
    const original =
      (name ? "event: " + name + "\n" : "") +
      data
        .split("\n")
        .map((line) => "data: " + line + "\n")
        .join("") +
      "\n";
    if (name === "error") report(data);
    if (plain && !anthropic && data.trim() === "[DONE]") {
      return finished
        ? original
        : 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
            original;
    }
    if (
      !initialInputs.size &&
      !/"(?:content_block_start|message_delta|message_stop|finish_reason|error)"|"content"\s*:\s*\[/.test(
        data,
      )
    )
      return original;
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      return original;
    }
    if (event?.error && name !== "error") report(data);
    if (!anthropic) {
      const choice = event?.choices?.[0];
      finished ||= !!choice?.finish_reason;
      if (Array.isArray(choice?.delta?.content)) {
        choice.delta.content = joinTextBlocks(choice.delta.content);
        return frame(event, name);
      }
      return original;
    }
    // The SDK finalizes arguments from deltas alone. Some gateways put all
    // input on the start frame. Prefer actual deltas when both are present.
    const block = event?.content_block;
    if (event?.type === "content_block_start" && block?.type === "tool_use") {
      if (block.input && Object.keys(block.input).length)
        initialInputs.set(event.index, block.input);
    } else if (
      event?.type === "content_block_delta" &&
      event.delta?.type === "input_json_delta" &&
      event.delta.partial_json
    ) {
      initialInputs.delete(event.index);
    } else if (event?.type === "content_block_stop") {
      const { index } = event;
      const input = initialInputs.get(index);
      if (input) {
        initialInputs.delete(index);
        const type = "content_block_delta";
        return (
          frame({ type, index, delta: toolInputDelta(input) }, type) + original
        );
      }
    }
    if (!plain) return original;
    if (event?.type === "message_delta") {
      finished ||= !!event.delta?.stop_reason;
      return event.delta
        ? original
        : frame({ ...event, delta: {} }, event.type);
    }
    if (!finished && event?.type === "message_stop") {
      return (
        frame(
          { type: "message_delta", delta: { stop_reason: "end_turn" } },
          "message_delta",
        ) + original
      );
    }
    if (
      event?.type !== "content_block_start" ||
      block?.type !== "text" ||
      !block.text
    )
      return original;
    const delta = { type: "text_delta", text: block.text };
    return (
      frame({ ...event, content_block: { ...block, text: "" } }, event.type) +
      frame(
        { type: "content_block_delta", index: event.index, delta },
        "content_block_delta",
      )
    );
  }
  let parser: ReturnType<typeof createParser>;
  const stream = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      start(out) {
        parser = createParser({
          onEvent: (event) => out.enqueue(encoder.encode(normalize(event))),
        });
      },
      transform(chunk) {
        parser.feed(decoder.decode(chunk, { stream: true }));
      },
      flush() {
        parser.feed(decoder.decode() + "\n\n");
      },
    }),
  );
  return new Response(stream, response);
}
