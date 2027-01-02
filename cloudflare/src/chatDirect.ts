import { parseAccept } from "hono/utils/accept";
import type { AiChatStreamEvent } from "../../shared/contracts";
import type { ChatHost } from "./chatHost";
import { HttpError } from "./domain";
import { input, cookieToken } from "./auth";
import { type DB, apiError } from "./http";
import { messageLimit } from "./chatSessions/originals";
import { sendAiChatMessage } from "./aiChat";
import { currentUserIdentity } from "./routes/account";

export function directInput(request: Request) {
  return input(
    request,
    [
      "sessionId",
      "requestId",
      "attachments",
      "content",
      "persona",
      "providerId",
      "model",
      "includeContext",
      "reasoningEffort",
      "opening",
      "space",
      "page",
    ],
    messageLimit,
  );
}

export function chatResponseFormat(accept = "") {
  for (const { type, params, q } of parseAccept(accept)) {
    if (q === 0) continue;
    const mediaType = type.toLowerCase();
    if (mediaType === "application/json") return "json";
    if (mediaType === "application/x-ndjson") {
      const trace = Object.entries(params).some(
        ([name, value]) => name.toLowerCase() === "trajectory" && value === "1",
      );
      return trace ? "trajectory" : "ndjson";
    }
  }
  return "json";
}

export function streamAiChatSend(
  db: DB,
  body: Record<string, unknown>,
  now: Date,
  source: Parameters<typeof sendAiChatMessage>[3],
  request: Request,
  includeTrace: boolean,
  release: () => void,
  ctx: Pick<ExecutionContext, "waitUntil">,
  httpRequestId?: string,
): Promise<Response> {
  const disconnect = new AbortController();
  const signal = AbortSignal.any([request.signal, disconnect.signal]);
  const encoder = new TextEncoder();
  return new Promise((resolve, reject) => {
    let output: ReadableStreamDefaultController<Uint8Array> | undefined;
    function emit(event: AiChatStreamEvent) {
      if (disconnect.signal.aborted) return;
      // Keep normal HTTP errors until the first event commits the response.
      if (!output) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            output = controller;
          },
          cancel() {
            disconnect.abort();
          },
        });
        resolve(
          new Response(stream, {
            headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
          }),
        );
      }
      output!.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
    }

    const sending = sendAiChatMessage(
      db,
      body,
      now,
      source,
      signal,
      (text) => emit({ type: "delta", text }),
      includeTrace ? emit : undefined,
    )
      .then((result) => emit({ type: "done", result }))
      .catch((cause) => {
        if (!output) return reject(cause);
        const {
          status,
          message: error,
          code,
        } = apiError(cause, {
          method: request.method,
          route: "/api/chat/send",
          ...(httpRequestId && { httpRequestId }),
          ...(typeof body.sessionId === "string" && {
            sessionId: body.sessionId,
          }),
          ...(typeof body.requestId === "string" && {
            requestId: body.requestId,
          }),
        });
        emit({ type: "error", status, error, code });
      })
      .finally(() => {
        release();
        if (!disconnect.signal.aborted) output?.close();
      });
    ctx.waitUntil(sending);
  });
}

export async function directResponse(
  account: ChatHost,
  request: Request,
  scheduled: boolean,
  httpRequestId?: string,
) {
  const db = account.db;
  const now = account.now;
  const { body, scheduledTask } = scheduled
    ? await request.json<{
        body: Record<string, unknown>;
        scheduledTask: string;
      }>()
    : { body: await directInput(request), scheduledTask: undefined };
  let session = typeof body.sessionId === "string" ? body.sessionId : undefined;
  const id = typeof body.requestId === "string" ? body.requestId : undefined;
  if (session && account.branches.child(session))
    throw new HttpError(409, "侧边聊天请通过后台任务发送", "side_chat");
  const format = chatResponseFormat(request.headers.get("Accept") ?? "");
  if (id && (account.admissions.has(id) || account.writer(id)))
    throw new HttpError(409, "此请求正在生成", "run_active");
  account.reserve(session);
  if (id) account.admissions.set(id, null);
  const release = () => {
    if (id) account.admissions.delete(id);
    if (session) account.writers.delete(session);
  };
  const database = account.env.DB;
  const portalUser =
    scheduledTask === undefined
      ? await currentUserIdentity(db, request, now.toISOString())
      : null;
  const source =
    scheduledTask !== undefined
      ? { scheduledTask, database, bucket: account.env.FILES }
      : {
          sessionToken: cookieToken(request),
          sandbox: account.env.SKILL_SANDBOX,
          database,
          bucket: account.env.FILES,
          openArtifactsOrigin: account.env.OPEN_ARTIFACTS_ORIGIN,
          openArtifactsPublicOrigin: account.env.OPEN_ARTIFACTS_PUBLIC_ORIGIN,
          openArtifactsSsoSecret: account.env.OPEN_ARTIFACTS_SSO_SECRET,
          portalUserId: portalUser?.id,
          reserveDaily: (today: string) => {
            if (session === today) return;
            account.reserve(today);
            if (session) account.writers.delete(session);
            session = today;
          },
        };
  if (!scheduled && format !== "json")
    return streamAiChatSend(
      db,
      body,
      now,
      source,
      request,
      format === "trajectory",
      release,
      account.ctx,
      httpRequestId,
    );
  try {
    return Response.json(
      await sendAiChatMessage(db, body, now, source, request.signal),
    );
  } finally {
    release();
  }
}
