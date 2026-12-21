import type { createStreamAttempt } from "@deepseek-ai/dsh-agent-loop";
import {
  ToolCallId,
  type StreamChunk,
  type ContentBlock,
  type FinishReason,
} from "@deepseek-ai/dsh-llm";
import type {
  AssistantMessage,
  AssistantMessageEvent,
  ToolCall,
} from "@earendil-works/pi-ai";
import { displayJsonValue } from "./display";

type Fragment = { time: number; delta: string };
const failure = { code: "UNKNOWN", message: "模型请求未完成" };

function finishReason(reason: AssistantMessage["stopReason"]): FinishReason {
  switch (reason) {
    case "stop":
      return { kind: "stop" };
    case "toolUse":
      return { kind: "tool-calls" };
    case "length":
      return { kind: "max-tokens" };
    case "aborted":
      return {
        kind: "aborted",
        failure: { code: "ABORTED", message: "已停止生成" },
      };
    default:
      return { kind: "error", failure };
  }
}

// Pi's final message is authoritative. Keep the timestamps of individual
// deltas, but never persist signatures, redacted thinking or raw credentials.
export class PiStream {
  constructor(readonly live: ReturnType<typeof createStreamAttempt>) {
    live.start();
  }
  private readonly started = new Set<number>();
  private readonly ended = new Set<number>();
  private readonly args = new Map<number, Fragment[]>();
  private externalReasoning = "";

  private push(chunk: StreamChunk, time = Date.now()) {
    this.live.push(chunk, time);
  }

  private start(index: number, blockType: ContentBlock["type"]) {
    if (this.started.has(index)) return;
    this.started.add(index);
    this.push({ type: "block-start", index, blockType });
  }
  private end(index: number, block: ContentBlock) {
    if (this.ended.has(index)) return;
    this.start(index, block.type);
    this.push({ type: "block-end", index, block });
    this.ended.add(index);
  }

  // The plain SSE provider delivers reasoning through a separate callback.
  // Reserve block 0 for it so Pi's first text block cannot overwrite it.
  thinking(delta: string) {
    if (!delta) return;
    this.start(0, "reasoning");
    this.externalReasoning += delta;
    this.push({ type: "reasoning-delta", index: 0, text: delta });
  }

  update(ev: AssistantMessageEvent) {
    if (!("contentIndex" in ev)) return;
    const index = ev.contentIndex + 1;
    switch (ev.type) {
      case "text_start":
        break;
      case "text_delta":
        this.start(index, "text");
        this.push({ type: "text-delta", index, text: ev.delta });
        break;
      case "text_end":
        this.end(index, { type: "text", text: ev.content });
        break;
      case "thinking_start":
      case "thinking_delta":
      case "thinking_end": {
        const block = ev.partial.content[ev.contentIndex];
        if (block?.type !== "thinking" || block.redacted) return;
        this.start(index, "reasoning");
        if (ev.type === "thinking_delta")
          this.push({ type: "reasoning-delta", index, text: ev.delta });
        if (ev.type === "thinking_end")
          this.end(index, { type: "reasoning", text: ev.content });
        break;
      }
      case "toolcall_start":
        this.start(index, "tool-call");
        break;
      case "toolcall_delta": {
        this.start(index, "tool-call");
        const pending = this.args.get(index) ?? [];
        pending.push({ time: Date.now(), delta: ev.delta });
        this.args.set(index, pending);
        break;
      }
      case "toolcall_end":
        this.tool(index, ev.toolCall);
        break;
    }
  }

  private tool(index: number, call: ToolCall) {
    if (this.ended.has(index)) return;
    const id = ToolCallId(call.id);
    const fragments = this.args.get(index) ?? [];
    const raw = fragments.map((f) => f.delta).join("");
    const safe = displayJsonValue(call.arguments);
    let args = safe;
    // Only retain the wire fragments after the entire object passes the
    // trajectory field policy and agrees with Pi's parsed final arguments.
    if (raw && !safe.includes("[已隐藏]") && !call.argumentsError) {
      try {
        if (JSON.stringify(JSON.parse(raw)) === safe) args = raw;
      } catch {
        // Pi can repair an incomplete JSON object. Keep its validated result.
      }
      if (args === raw) {
        for (const { time, delta } of fragments)
          this.push(
            {
              type: "tool-call-delta",
              index,
              id,
              name: call.name,
              argumentsDelta: delta,
            },
            time,
          );
      }
    }
    this.args.delete(index);
    this.end(index, {
      type: "tool-call",
      id,
      name: call.name,
      arguments: args,
    });
  }

  finish(reason: AssistantMessage["stopReason"], message?: AssistantMessage) {
    if (this.externalReasoning)
      this.end(0, { type: "reasoning", text: this.externalReasoning });
    message?.content.forEach((block, i) => {
      const index = i + 1;
      if (block.type === "text")
        this.end(index, { type: "text", text: block.text });
      if (block.type === "thinking" && !block.redacted)
        this.end(index, { type: "reasoning", text: block.thinking });
      if (block.type === "toolCall") this.tool(index, block);
    });
    if (message?.usage.totalTokens) {
      const { input, output, cacheRead, cacheWrite, totalTokens, reasoning } =
        message.usage;
      this.push({
        type: "usage",
        usage: {
          inputTokens: input,
          outputTokens: output,
          totalTokens,
          cacheReadTokens: cacheRead,
          cacheWriteTokens: cacheWrite,
          ...(reasoning !== undefined && { reasoningTokens: reasoning }),
        },
      });
    }
    this.push({ type: "finish", reason: finishReason(reason) });
    return this.live;
  }
}
