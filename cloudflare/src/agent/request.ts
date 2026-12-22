import {
  createAssistantMessage,
  createToolResultMessage,
  ToolCallId,
  type ContentBlock,
  type RequestMessage,
} from "@deepseek-ai/dsh-llm";
import {
  getCurrentSystemPrompt,
  getCurrentTools,
  type TranscriptContext,
  type Context,
  type AssistantMessage,
  type ImageContent,
} from "@earendil-works/pi-ai";

// D1 owns the compacted prefix. Session events intentionally store redacted
// calls, so native replay metadata and private arguments stay in this turn.
export function requestInput(
  { messages }: TranscriptContext,
  replay: WeakMap<AssistantMessage, unknown>,
  userImages: ContentBlock[] = [],
) {
  let imageIndex = 0;
  const input: RequestMessage[] = [];
  const inline = new Map<
    number,
    Array<{ index: number; image: ImageContent }>
  >();
  for (const message of messages) {
    if (message.role === "system") continue;
    const content: ContentBlock[] = [];
    if (typeof message.content === "string")
      content.push({ type: "text", text: message.content });
    else
      for (const [index, block] of message.content.entries()) {
        switch (block.type) {
          case "text":
            content.push({ type: "text", text: block.text });
            break;
          case "thinking":
            content.push({ type: "reasoning", text: block.thinking });
            break;
          case "toolCall":
            content.push({
              type: "tool-call",
              id: ToolCallId(block.id),
              name: block.name,
              arguments: JSON.stringify(
                block.argumentsError ? {} : block.arguments,
              ),
            });
            break;
          case "image": {
            const stored =
              message.role === "user" ? userImages[imageIndex++] : undefined;
            if (stored) {
              content.push(stored);
              break;
            }
            const parts = inline.get(input.length) ?? [];
            parts.push({ index, image: block });
            inline.set(input.length, parts);
            break;
          }
        }
      }
    if (message.role === "assistant")
      input.push(
        createAssistantMessage({
          source: {
            model: message.model,
            provider: message.provider,
            replayState: replay.get(message),
          },
          content,
        }),
      );
    else if (message.role === "toolResult")
      input.push(
        createToolResultMessage({
          callId: ToolCallId(message.toolCallId),
          isError: message.isError,
          content,
        }),
      );
    else input.push({ role: "user", content });
  }
  const tools = getCurrentTools(messages).map(
    ({ name, description, parameters }) => ({
      name,
      description,
      parameters: { ...parameters },
    }),
  );
  return {
    input: {
      messages: input,
      system: getCurrentSystemPrompt(messages),
      tools,
      toolHistory: undefined,
    },
    toolChoice: tools.length ? ("auto" as const) : undefined,
    // Direct sends and image-returning tools can carry bytes without any
    // durable attachment. Restore them before the adapter binds prefix hashes.
    inlineImages(context: Context) {
      for (const [position, msg] of context.messages.entries()) {
        if (
          !inline.has(position) &&
          msg.role === "user" &&
          Array.isArray(msg.content) &&
          msg.content.length === 1 &&
          msg.content[0].type === "text"
        )
          msg.content = msg.content[0].text;
      }
      for (const [position, parts] of inline) {
        const msg = context.messages[position];
        if (
          (msg.role !== "user" && msg.role !== "toolResult") ||
          !Array.isArray(msg.content)
        )
          throw new Error("图片与会话位置不匹配");
        for (const { index, image } of parts)
          msg.content.splice(index, 0, image);
      }
    },
  };
}
