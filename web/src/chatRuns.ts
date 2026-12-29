import { errorFields, logger, redactLogText } from "../../shared/logger.ts";
import { readPreference, savePreference } from "./localPreferences.ts";
import type { AiChatSendInput, ChatModelBinding } from "../../shared/contracts";
import {
  connectionOf,
  watchReply,
  watchSession,
} from "./chatPlugins/observe.ts";
import type {
  ChatRun,
  ChatProgress,
  QueuedChatMessage,
  RunEffects,
  RunSnapshot,
} from "../../shared/chatRuns";
import type { TraceFrame } from "../../shared/trajectory";
import { ApiError, getAiChatSession, request } from "./api.ts";
import { originalUpload, type UploadHost } from "./chatDock/upload.ts";

const base = "/api/chat/runs";
export type ChatInput = AiChatSendInput & { requestId: string };
export type QueueInput = ChatModelBinding &
  Pick<ChatInput, "requestId" | "content" | "reasoningEffort" | "attachments">;
export function newRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export function chatQueue(session: string) {
  const path = base + "/queue/" + session;
  return {
    add: (input: QueueInput, host: UploadHost) =>
      submitMessage<QueuedChatMessage[]>(
        path,
        input,
        new AbortController().signal,
        originalUpload<QueuedChatMessage[]>(input, host, path),
        (items) =>
          Array.isArray(items) &&
          items.some((item) => item?.id === input.requestId),
      ).catch(async (error) => {
        // The inbox may have advanced between a lost receipt and its retry.
        if (error instanceof ApiError && error.status === 409) {
          const job = await readRun(input.requestId).catch(() => undefined);
          if (job?.id === input.requestId && job.session.id === session) return;
        }
        throw error;
      }),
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
  if (id === null || id) savePreference(key, id, "sessionStorage");
  else return readPreference(key, "sessionStorage");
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

function reportFailure(
  event: "chat.submission_failed" | "chat.snapshot_failed",
  error: unknown,
  attempts: number,
  secrets?: string[],
) {
  if (error instanceof ApiError && !error.reason) return;
  logger.warn({
    event,
    attempts,
    ...(error instanceof ApiError && {
      reason: error.reason,
      status: error.status,
      ...error.upstream,
      ...(error.upstream?.upstreamBody && {
        upstreamBody: redactLogText(error.upstream.upstreamBody, secrets),
      }),
    }),
    ...errorFields(error, secrets),
  });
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
        : await request<T>(path, {
            method: "POST",
            body,
            signal,
            deferFailureLog: true,
          });
      if (!valid(receipt))
        throw new ApiError("未收到有效的任务回执，请重试", 200, undefined, {
          reason: "invalid_receipt",
        });
      return receipt;
    } catch (error) {
      if (signal.aborted) throw error;
      if (!admissionUncertain(error) || attempt >= 2) {
        reportFailure("chat.submission_failed", error, attempt + 1, [
          input.content,
          ...(input.attachments ?? []).map((file) => file.name),
        ]);
        throw error;
      }
      await pause(400 * 2 ** attempt, signal);
      signal.throwIfAborted();
    }
  }
}

type End =
  | { type: "saved"; next?: ChatRun; effects?: RunEffects }
  | { type: "partial"; progress: ChatProgress };

export type TraceUpdate = TraceFrame | NonNullable<RunSnapshot["trace"]>;

// Controller subscriptions carry the reply. Only business state needs a
// snapshot when attaching to an existing turn or after a connection reset.
export async function followRun(
  host: UploadHost,
  job: Pick<ChatRun, "id" | "session">,
  signal: AbortSignal,
  show: (text: string, live: string) => void,
  trace: (frame: TraceUpdate) => void,
  reconnect: (value: boolean) => void,
): Promise<End> {
  const { id, session } = job;
  const ctx = await host.current;
  signal.throwIfAborted();
  const done = Promise.withResolvers<End>();
  const cleanup: (() => void)[] = [];
  let request = 0;
  let pending: TraceFrame[] | undefined;
  const abort = () => done.reject(signal.reason);
  async function snapshot(attempt = 0) {
    const generation = ++request;
    pending = [];
    try {
      const progress = await requestSnapshot(id, signal);
      if (generation !== request || signal.aborted) return;
      if (progress.state !== "running" && !progress.settling) {
        done.resolve(
          progress.state === "complete"
            ? { type: "saved" }
            : { type: "partial", progress },
        );
        return;
      }
      if (!ctx?.get("sessions"))
        throw new Error("会话客户端未连接，请重新打开对话");
      if (progress.trace) trace(progress.trace);
      for (const frame of pending)
        if (frame.seq > (progress.trace?.seq ?? 0)) trace(frame);
      pending = undefined;
    } catch (error) {
      if (generation !== request || signal.aborted) return;
      if (ctx?.get("sessions") && admissionUncertain(error)) {
        // A transport reset will request a fresh baseline on the next generation.
        if (!connectionOf(ctx).generation.getSnapshot()) return;
        if (attempt < 2) {
          await pause(400 * 2 ** attempt, signal);
          if (generation === request && !signal.aborted)
            return void snapshot(attempt + 1);
          return;
        }
      }
      reportFailure("chat.snapshot_failed", error, attempt + 1);
      done.reject(error);
    }
  }
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (ctx?.get("sessions")) {
      cleanup.push(
        ctx.remote.$on("chat/run", (notice) => {
          if (notice.type === "trajectory" && notice.runId === id) {
            if (pending) pending.push(notice);
            else trace(notice);
          }
          if (notice.type !== "state" || notice.job.id !== id) return;
          if (notice.job.state === "complete")
            done.resolve({
              type: "saved",
              next: notice.next,
              effects: notice.effects,
            });
          else if (notice.job.state !== "running") void snapshot();
        }),
      );
      const connection = connectionOf(ctx).generation;
      cleanup.push(
        connection.subscribe(() => {
          const online = !!connection.getSnapshot();
          reconnect(!online);
          if (online) void snapshot();
        }),
      );
      cleanup.push(
        watchSession(ctx, session.id, (binding) => {
          const unlisten = watchReply(binding, id, show);
          const state = binding.session;
          let running = state.getSnapshot().running;
          const off = state.subscribe(() => {
            const next = state.getSnapshot();
            if (next.removed) done.reject(new ApiError("会话已删除", 404));
            if (running && !next.running) void snapshot();
            running = next.running;
          });
          return () => {
            off();
            unlisten();
          };
        }),
      );
    }
    void snapshot();
    return await done.promise;
  } finally {
    request++;
    signal.removeEventListener("abort", abort);
    for (const off of cleanup) off();
  }
}

function requestSnapshot(id: string, signal: AbortSignal) {
  return request<RunSnapshot>(base + "/" + id + "?trace=1", {
    signal,
    deferFailureLog: true,
  });
}
