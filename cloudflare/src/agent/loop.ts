import {
  runAgentLoop,
  type AgentTool,
  type StreamFn,
} from "@earendil-works/pi-agent-core";
import {
  contentText,
  type Api,
  type AssistantMessage,
  type Message,
  type Model,
} from "@earendil-works/pi-ai";

export type TextMessage = { role: "user" | "assistant"; content: string };

export function assistantMessage(
  model: Model<Api>,
  text: string,
): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
  };
}

export async function runAgent({
  model,
  stream,
  prompt,
  history = [],
  system,
  tools = [],
  signal,
  onDelta,
}: {
  model: Model<Api>;
  stream: StreamFn;
  prompt: string;
  history?: TextMessage[];
  system?: string;
  tools?: AgentTool[];
  signal?: AbortSignal;
  onDelta?: (delta: string) => void;
}) {
  const timestamp = Date.now();
  const messages: Message[] = history.map(({ role, content }) =>
    role === "assistant"
      ? assistantMessage(model, content)
      : { role, content, timestamp },
  );
  if (system) messages.unshift({ role: "system", content: system, timestamp });

  let visible = "";
  const output = await runAgentLoop(
    [{ role: "user", content: prompt, timestamp }],
    { messages, tools },
    { model, convertToLlm: (items) => items },
    (event) => {
      if (event.type !== "message_update") return;
      const update = event.assistantMessageEvent;
      if (update.type === "text_delta") {
        visible += update.delta;
        onDelta?.(update.delta);
      }
    },
    signal,
    stream,
  );
  const last = output.at(-1);
  const reply = last?.role === "assistant" ? last : undefined;
  const text = visible || (reply && contentText(reply.content)) || "";
  return { reply, text };
}
