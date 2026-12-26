import type { AiChatMessage, AiChatSendInput } from "../../shared/contracts";
import { AI_CHAT_SANDBOX_TIMEOUT_MS } from "../../shared/contracts.ts";
import type {
  ChatRun,
  ChatProgress,
  QueuedChatMessage,
  RunEvent,
} from "../../shared/chatRuns";
import type { TraceFrame } from "../../shared/trajectory";
import { ApiError, getAiChatSession, request, readChatEvents } from "./api.ts";
import { originalUpload, type UploadHost } from "./chatDock/upload.ts";

// A successful turn supersedes all older pending proposals in the same D1 batch.
export function appendChatTurn(
  messages: AiChatMessage[],
  userMessage: AiChatMessage,
  assistantMessage: AiChatMessage,
): AiChatMessage[] {
  return [
    ...messages.map((m): AiChatMessage =>
      m.proposal?.state === "pending"
        ? { ...m, proposal: { ...m.proposal, state: "superseded" } }
        : m,
    ),
    userMessage,
    assistantMessage,
  ];
}

const base = "/api/chat/runs";
export type ChatInput = AiChatSendInput & { requestId: string };
export type QueueInput = Pick<
  ChatInput,
  "requestId" | "content" | "reasoningEffort" | "attachments"
>;
export function newRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export function chatQueue(session: string) {
  const path = base + "/queue/" + session;
  return {
    list: () => request<QueuedChatMessage[]>(path),
    add: (input: QueueInput, host: UploadHost) =>
      submitMessage<QueuedChatMessage[]>(
        path,
        input,
        new AbortController().signal,
        originalUpload<QueuedChatMessage[]>(input, host, path),
        (items) =>
          Array.isArray(items) &&
          items.some((item) => item?.id === input.requestId),
      ),
    edit: ({ id, content }: QueuedChatMessage) =>
      request<QueuedChatMessage[]>(path + "/" + id, {
        method: "POST",
        body: JSON.stringify({ content }),
      }),
    remove: (id: string) =>
      request<QueuedChatMessage[]>(path + "/" + id, { method: "DELETE" }),
    resume: () => request<ChatRun>(path + "/resume", { method: "POST" }),
  };
}
export const listRuns = () => request<ChatRun[]>(base);
const sessionRun = (id: string) =>
  request<(ChatProgress & { prior: ChatProgress[] }) | null>(
    base + "?session=" + encodeURIComponent(id),
  );
// A reply can commit between the status and history reads.
export async function restoreChatRun(id: string) {
  const job = await sessionRun(id);
  const loaded = await getAiChatSession(id);
  const follow =
    job?.state === "running" &&
    !loaded.messages.some((message) => message.id === job.id);
  return { job, loaded, follow };
}
export const readRun = (id: string) => request<ChatProgress>(base + "/" + id);
export const stopRun = (id: string) =>
  request<void>(base + "/" + id, { method: "DELETE" });
export const markSeen = (id: string) =>
  request<void>(base + "/" + id + "/seen", { method: "POST" });

// Keep just the navigation target, never the question, files or tool results.
export function lastChat(user: string, id?: string | null) {
  const key = "chat:selection:" + user;
  try {
    if (id === null) sessionStorage.removeItem(key);
    else if (id) sessionStorage.setItem(key, id);
    else return sessionStorage.getItem(key);
  } catch {
    /* Storage is optional. */
  }
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

// A missing acknowledgement may hide a run the server already accepted.
export function admissionUncertain(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.status === 0 ||
      (error.status >= 200 && error.status < 300) ||
      error.status >= 500)
  );
}

export function startRun(
  input: ChatInput,
  signal: AbortSignal,
  upload?: (signal: AbortSignal) => Promise<ChatRun>,
) {
  return submitMessage<ChatRun>(
    base,
    input,
    signal,
    upload,
    (job) =>
      job?.id === input.requestId &&
      typeof job.session?.id === "string" &&
      /^[a-f0-9]{24}$/.test(job.session.id) &&
      (!input.sessionId || job.session.id === input.sessionId) &&
      ["running", "complete", "failed", "interrupted"].includes(job.state),
  );
}

async function submitMessage<T>(
  path: string,
  input: ChatInput,
  signal: AbortSignal,
  upload: ((signal: AbortSignal) => Promise<T>) | undefined,
  valid: (receipt: T) => boolean,
) {
  const body = upload ? undefined : JSON.stringify(input);
  for (let attempt = 0; ; attempt++) {
    try {
      const receipt = upload
        ? await upload(signal)
        : await request<T>(path, { method: "POST", body, signal });
      if (!valid(receipt))
        throw new ApiError("未收到有效的任务回执，请重试", 200);
      return receipt;
    } catch (error) {
      if (signal.aborted || !admissionUncertain(error) || attempt >= 2)
        throw error;
      await pause(400 * 2 ** attempt, signal);
      signal.throwIfAborted();
    }
  }
}

type End = Extract<RunEvent, { type: "done" | "saved" | "partial" }>;
export async function followRun(
  id: string,
  signal: AbortSignal,
  delta: (text: string) => void,
  trace: (frame: TraceFrame) => void,
  reconnect: (value: boolean) => void,
): Promise<End> {
  let cursor = 0;
  let retries = 0;
  while (true) {
    signal.throwIfAborted();
    try {
      return await request<End>(
        base + "/" + id + "/stream?after=" + cursor,
        { signal, timeoutMs: AI_CHAT_SANDBOX_TIMEOUT_MS + 30000 },
        async (response) => {
          reconnect(false);
          for await (const event of readChatEvents<RunEvent>(response)) {
            signal.throwIfAborted();
            switch (event.type) {
              case "delta":
                delta(event.text);
                break;
              case "trajectory":
                trace(event);
                break;
              case "error":
                return { type: "partial", progress: await readRun(id) };
              default:
                return event;
            }
            cursor++;
            retries = 0;
          }
          throw new ApiError("回复连接中断", 502);
        },
      );
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 404 || error.status === 409)
        return { type: "saved" };
      if (error.status > 0 && error.status < 500) throw error;
      reconnect(true);
      await pause(Math.min(500 * 2 ** retries++, 8000), signal);
    }
  }
}
