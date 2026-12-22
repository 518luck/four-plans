import {
  createAssistantMessage,
  ToolCallId,
  type ContentBlock,
} from "@deepseek-ai/dsh-llm";
import type { RequestHooks } from "@deepseek-ai/dsh-llm-pi-ai";
import type { TurnContext } from "./messages.ts";
import type { AssistantMessage } from "./stream.ts";

// The durable log holds redacted arguments. Keep replay data on this turn's
// private DSH messages only, so the provider can verify tool continuations.
export function assistantInput(reply: AssistantMessage, replayState: unknown) {
  const content: ContentBlock[] = [];
  for (const part of reply.content) {
    if (part.type === "text") content.push({ type: "text", text: part.text });
    if (part.type === "thinking")
      content.push({ type: "reasoning", text: part.thinking });
    if (part.type === "toolCall")
      content.push({
        type: "tool-call",
        id: ToolCallId(part.id),
        name: part.name,
        arguments: JSON.stringify(part.argumentsError ? {} : part.arguments),
      });
  }
  return createAssistantMessage({
    source: { model: reply.model, provider: reply.provider, replayState },
    content,
  });
}

export function requestInput({ messages, tools }: TurnContext): RequestHooks {
  const input = messages.filter((m) => m.role !== "system");
  return {
    input: {
      messages: input.map(({ images: _, toolName: __, ...message }) => message),
      tools,
      toolHistory: undefined,
      system:
        messages[0]?.role === "system"
          ? messages[0].content
              .map((b) => (b.type === "text" ? b.text : ""))
              .join("\n")
          : "",
    },
    toolChoice: tools.length ? "auto" : undefined,
    inlineImages(context) {
      for (const [position, msg] of context.messages.entries()) {
        const images = input[position]?.images;
        if (images?.length) {
          if (
            (msg.role !== "user" && msg.role !== "toolResult") ||
            !Array.isArray(msg.content)
          )
            throw new Error("图片与会话位置不匹配");
          msg.content.push(...images);
        } else if (
          msg.role === "user" &&
          Array.isArray(msg.content) &&
          msg.content.length === 1 &&
          msg.content[0].type === "text"
        ) {
          msg.content = msg.content[0].text;
        }
      }
    },
  };
}
