import {
  CONTEXT_WINDOW_EXCEEDED_CODE,
  ToolCallId,
  type StreamChunk,
} from "@deepseek-ai/dsh-llm";
import type { toStreamChunks } from "@deepseek-ai/dsh-llm-pi-ai";
import { displayJsonValue } from "../chatSessions/display.ts";

export type AssistantMessageEvent =
  Parameters<typeof toStreamChunks>[0] extends AsyncIterable<infer E>
    ? E
    : never;
export type AssistantMessage = Extract<
  AssistantMessageEvent,
  { type: "done" }
>["message"];
export type ToolCall = Extract<
  AssistantMessage["content"][number],
  { type: "toolCall" }
>;
export function contentText(content: AssistantMessage["content"]) {
  return content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
}

// Keep provider replay material (signatures, private reasoning and raw tool
// input) in the current request only. The controller publishes these chunks.
export async function* chatChunks(
  dispatch: (
    observe: (
      events: AsyncIterable<AssistantMessageEvent>,
    ) => AsyncIterable<AssistantMessageEvent>,
  ) => AsyncIterable<StreamChunk>,
  signal: AbortSignal,
  update: (event: AssistantMessageEvent) => void,
  finish: (
    reply: AssistantMessage,
    failure?: string,
    replayState?: unknown,
  ) => void,
): AsyncGenerator<StreamChunk> {
  let reply: AssistantMessage | undefined;
  async function* visible(
    events: AsyncIterable<AssistantMessageEvent>,
  ): AsyncGenerator<AssistantMessageEvent> {
    for await (const event of events) {
      signal.throwIfAborted();
      if (event.type === "done" || event.type === "error") {
        reply = event.type === "done" ? event.message : event.error;
      } else if ("contentIndex" in event) {
        const part = event.partial.content[event.contentIndex];
        if (part?.type === "thinking" && part.redacted) continue;
        update(event);
      }
      if (event.type === "toolcall_end" && event.toolCall.argumentsError) {
        // Only the tool validator may see the malformed fragment and error.
        buffered.delete(event.contentIndex);
        yield {
          ...event,
          toolCall: {
            ...event.toolCall,
            arguments: {},
            argumentsError: undefined,
          },
        };
        continue;
      }
      yield event;
    }
  }
  const ended = new Set<number>();
  const buffered = new Map<
    number,
    Extract<StreamChunk, { type: "tool-call-delta" }>[]
  >();
  for await (const chunk of dispatch(visible)) {
    if (chunk.type === "tool-call-delta") {
      const parts = buffered.get(chunk.index) ?? [];
      Object.defineProperty(chunk, Symbol.for("four-plans.receivedAt"), {
        value: Date.now(),
      });
      parts.push(chunk);
      buffered.set(chunk.index, parts);
      continue;
    }
    if (chunk.type === "block-end") {
      ended.add(chunk.index);
      if (chunk.block.type === "tool-call") {
        const safe = displayJsonValue(JSON.parse(chunk.block.arguments));
        const parts = buffered.get(chunk.index) ?? [];
        buffered.delete(chunk.index);
        const raw = parts.map((p) => p.argumentsDelta).join("");
        let args = safe;
        if (raw && !safe.includes("[已隐藏]")) {
          try {
            if (JSON.stringify(JSON.parse(raw)) === safe) args = raw;
          } catch {
            /* Keep the SDK's parsed arguments for repaired JSON. */
          }
          if (args === raw) yield* parts;
        }
        yield { ...chunk, block: { ...chunk.block, arguments: args } };
        continue;
      }
    }
    if (chunk.type === "finish") {
      const failure =
        chunk.reason.kind === "error" || chunk.reason.kind === "aborted"
          ? chunk.reason.failure
          : undefined;
      if (
        failure?.code !== CONTEXT_WINDOW_EXCEEDED_CODE &&
        (reply?.errorMessage === "ai_empty" ||
          (reply &&
            (reply.stopReason === "stop" || reply.stopReason === "length") &&
            !reply.content.some(
              (block) =>
                block.type === "toolCall" ||
                (block.type === "text" && block.text.trim()),
            )))
      ) {
        if (reply) finish(reply, "ai_empty");
        yield {
          type: "finish",
          reason: {
            kind: "error",
            failure: { code: "ai_empty", message: "模型未返回有效文本" },
          },
        };
        return;
      }
      if (reply) finish(reply, failure?.code, chunk.replayState);
      if (chunk.reason.kind === "error" || chunk.reason.kind === "aborted") {
        yield {
          type: "finish",
          reason: {
            kind: chunk.reason.kind,
            failure: {
              code: chunk.reason.failure.code,
              message: "模型请求未完成",
            },
          },
        };
        return;
      }
      // Non-streaming providers may deliver the entire answer only on done.
      for (const [index, part] of (reply?.content ?? []).entries()) {
        if (ended.has(index)) continue;
        if (part.type === "thinking" && !part.redacted)
          yield {
            type: "block-end",
            index,
            block: { type: "reasoning", text: part.thinking },
          };
        if (part.type === "toolCall")
          yield {
            type: "block-end",
            index,
            block: {
              type: "tool-call",
              id: ToolCallId(part.id),
              name: part.name,
              arguments: displayJsonValue(
                part.argumentsError ? {} : part.arguments,
              ),
            },
          };
        if (part.type === "text")
          yield {
            type: "block-end",
            index,
            block: { type: "text", text: part.text },
          };
      }
      yield { type: "finish", reason: chunk.reason };
      return;
    }
    yield chunk;
  }
}
