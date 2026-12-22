import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
export class AgentError extends Error {}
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
