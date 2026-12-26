import type {
  AiChatMessage,
  AiChatSessionSummary,
  AiChatStreamEvent,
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
};

export type RunEvent =
  | (AiChatStreamEvent & { next?: ChatRun })
  | { type: "saved" }
  | { type: "partial"; progress: ChatProgress };

export type SideChat = {
  id: string;
  title: string;
  cut: string;
  inherited: number;
  state: ChatRunState | null;
};
