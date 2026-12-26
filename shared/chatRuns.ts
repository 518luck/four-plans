import type {
  AiChatMessage,
  AiChatSessionSummary,
  AiChatSendResponse,
} from "./contracts";

export type ChatRunState = "running" | "complete" | "failed" | "interrupted";

export type QueuedChatMessage = {
  id: string;
  content: string;
  fileNames?: string[];
};

export type ChatRun = {
  id: string;
  session: AiChatSessionSummary;
  startedAt: number;
  state: ChatRunState;
  unread: boolean;
};

export type ChatProgress = ChatRun & {
  content: string;
  hadFiles: boolean;
  reply: string;
  thinking?: AiChatMessage["thinking"];
  toolCalls?: AiChatMessage["toolCalls"];
  error?: string;
  status?: number;
};

export type RunSnapshot = ChatProgress & {
  settling?: boolean;
  trace?: { seq: number; records: import("./trajectory").TraceRecord[] };
};

export type RunEffects = Pick<
  AiChatSendResponse,
  "createdPlanId" | "createdPlanTagId" | "boardView"
>;

// The Session Controller already carries assistant chunks, history and inbox.
// Only the application's trace and commit receipts travel over Remote Events.
export type RunNotice =
  | import("./trajectory").TraceFrame
  | {
      type: "state";
      job: ChatRun;
      side: boolean;
      next?: ChatRun;
      effects?: RunEffects;
    }
  | { type: "seen"; id: string };

export type SideChat = {
  id: string;
  title: string;
  cut: string;
  inherited: number;
  state: ChatRunState | null;
};

// Only display prompts explicitly addressed to this conversation. A fork can
// inherit the parent’s inbox history, including queued attachment references.
type PendingPrompt = {
  id: string;
  queuedFor?: string;
  content: readonly { type: string; text?: string }[];
  queuedFiles?: readonly { name: string }[];
};
export function queueItems(
  messages: readonly PendingPrompt[],
  session: string,
): QueuedChatMessage[] {
  return messages.flatMap((message) => {
    const block = message.content[0];
    if (
      message.queuedFor !== session ||
      block?.type !== "text" ||
      typeof block.text !== "string"
    )
      return [];
    const fileNames = message.queuedFiles?.map((file) => file.name);
    return [
      { id: message.id, content: block.text, ...(fileNames && { fileNames }) },
    ];
  });
}

// Controller-created inputs carry a generated message id and the client's
// stable request id in the source. Direct Inbox writes carry the latter as id.
export function requestIdentity(message: { id: string; source: object }) {
  const { source } = message;
  return "rpcId" in source && typeof source.rpcId === "string"
    ? source.rpcId
    : message.id;
}
