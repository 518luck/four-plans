import type {
  AiChatSendInput,
  AiChatSendResponse,
  AiChatStreamEvent,
} from "../../shared/contracts";
import type { ReplyToolCall, TraceFrame } from "../../shared/trajectory";
import { ApiError, sendAiChatMessage } from "./api.ts";

export interface ChatSnapshot {
  input: AiChatSendInput & { requestId: string };
  startedAt: number;
  reply: string;
  toolCalls?: ReplyToolCall[];
  hadFiles: boolean;
}

// Only a tab reload needs a checkpoint. Never put attachments or tool arguments in storage.
export function saveChatSnapshot(username: string, snapshot: ChatSnapshot) {
  try {
    const { attachments, ...input } = snapshot.input;
    sessionStorage.setItem(
      "chat:pending:" + username,
      JSON.stringify({ ...snapshot, input }),
    );
  } catch {
    // Storage can be disabled in private browsing.
  }
}

export function takeChatSnapshot(username: string): ChatSnapshot | undefined {
  try {
    const key = "chat:pending:" + username;
    const value = sessionStorage.getItem(key);
    if (!value) return;
    sessionStorage.removeItem(key);
    const snapshot = JSON.parse(value);
    if (
      /^[a-f0-9]{32}$/.test(snapshot?.input?.requestId) &&
      snapshot.input.space === "chat"
    )
      return snapshot;
  } catch {
    return;
  }
}

type WorkerEvent =
  | AiChatStreamEvent
  | { type: "missing" }
  | {
      type: "replay";
      events: AiChatStreamEvent[];
      attachments?: AiChatSendInput["attachments"];
    };

export function streamChat(
  input: AiChatSendInput,
  signal: AbortSignal,
  onDelta: (text: string) => void,
  onTrace: (frame: TraceFrame) => void,
  resume?: (files: NonNullable<AiChatSendInput["attachments"]>) => void,
) {
  const interrupted = () =>
    new ApiError(
      "刷新后未能接回原回复，已保留收到的内容。",
      502,
      "stream_missing",
    );
  let worker: SharedWorker;
  try {
    worker = new SharedWorker(
      new URL("./chatSend.worker.ts", import.meta.url),
      {
        type: "module",
        name: input.requestId,
        extendedLifetime: true,
      } as WorkerOptions & { extendedLifetime: boolean },
    );
  } catch {
    if (resume) return Promise.reject(interrupted());
    return sendAiChatMessage(input, signal, onDelta, onTrace);
  }
  const port = worker.port;
  function close() {
    port.postMessage("close");
    port.close();
  }
  return new Promise<AiChatSendResponse>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
    worker.onerror = () =>
      reject(
        resume ? interrupted() : new ApiError("聊天连接失败，请重试", 502),
      );
    function receive(event: WorkerEvent) {
      switch (event.type) {
        case "missing":
          return reject(interrupted());
        case "replay":
          resume?.(event.attachments ?? []);
          return event.events.forEach(receive);
        case "delta":
          return onDelta(event.text);
        case "trajectory":
          return onTrace(event);
        case "done":
          return resolve(event.result);
        case "error":
          return reject(new ApiError(event.error, event.status, event.code));
      }
    }
    port.onmessage = ({ data }) => receive(data);
    port.postMessage(resume ? "resume" : input);
  }).finally(close);
}
