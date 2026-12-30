import type { RequestMessage, ToolSchema } from "@deepseek-ai/dsh-llm";

export class AgentError extends Error {
  readonly reason: string;

  constructor(reason: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.reason = reason;
  }
}
export type TextMessage = { role: "user" | "assistant"; content: string };
export type ImageContent = { type: "image"; data: string; mimeType: string };
export type ToolResult = {
  content: ({ type: "text"; text: string } | ImageContent)[];
  details?: Record<string, unknown> & {
    structuredOnly?: boolean;
    sources?: { name: string; messageId: string }[];
    webUrl?: string;
  };
  isError?: boolean;
  terminate?: boolean;
};
export interface AgentTool<Args = Record<string, unknown>> extends ToolSchema {
  mcpToolName?: string;
  label: string;
  executionMode?: "sequential" | "parallel";
  execute(
    id: string,
    args: Args,
    signal: AbortSignal,
    onUpdate: (result: ToolResult) => void,
  ): Promise<ToolResult>;
}

// Inline bytes only live in this turn. DSH persists attachment references.
export type TurnMessage = RequestMessage & {
  images?: ImageContent[];
  toolName?: string;
};
export type TurnContext = { messages: TurnMessage[]; tools: ToolSchema[] };
