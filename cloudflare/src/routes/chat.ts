import { overviewRun } from "../../../shared/chatOverview";
import { Hono } from "hono";
import { parseAccept } from "hono/utils/accept";
import { type ApiEnv, type DB, apiError } from "../http";
import {
  artifactHistory,
  downloadArtifact,
  updateArtifact,
} from "../chatArtifacts";
import { readAttachment, readImage } from "../chatAttachments";
import {
  maxAttachmentBytes,
  maxMediaLength,
} from "../../../shared/chatAttachments.mjs";
import type { AiChatStreamEvent } from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mjs";
import { input, cookieToken } from "../auth";
import { mascotSessionId } from "../mascotConversation";
import {
  cancelAiChatSend,
  getAiChatSession,
  getChatTrajectory,
  sendAiChatMessage,
  updateAiChatSession,
} from "../aiChat";

function chatResponseFormat(accept = "") {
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

function streamAiChatSend(
  db: DB,
  body: Record<string, unknown>,
  now: Date,
  sessionToken: string,
  sandbox: ApiEnv["Bindings"]["SKILL_SANDBOX"],
  requestSignal: AbortSignal,
  includeTrace: boolean,
  ctx: Pick<ExecutionContext, "waitUntil">,
): Promise<Response> {
  const disconnect = new AbortController();
  const signal = AbortSignal.any([requestSignal, disconnect.signal]);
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
      { sessionToken, sandbox },
      signal,
      (text) => emit({ type: "delta", text }),
      includeTrace ? emit : undefined,
    )
      .then((result) => emit({ type: "done", result }))
      .catch((cause) => {
        if (!output) return reject(cause);
        const { status, message: error, code } = apiError(cause);
        emit({ type: "error", status, error, code });
      })
      .finally(() => {
        if (!disconnect.signal.aborted) output?.close();
      });
    ctx.waitUntil(sending);
  });
}

export const chatRoutes = new Hono<ApiEnv>();

// The authenticated workspace has one owner (users.id = 1). Route all browsers
// to the same coordinator, including deletes so they cannot race a late save.
async function forwardRun(namespace: DurableObjectNamespace, request: Request) {
  const response = await namespace.getByName("user:1").fetch(request);
  return new Response(response.body, response);
}

chatRoutes.on(["POST", "GET"], "/dsh/api/*", async (c) => {
  const response = await c.env.CHAT_RUNS.getByName("user:1").fetch(c.req.raw);
  return response.webSocket ? response : new Response(response.body, response);
});

chatRoutes.on(["POST", "GET", "DELETE"], ["/runs", "/runs/*"], (c) =>
  forwardRun(c.env.CHAT_RUNS, c.req.raw),
);

chatRoutes.get("/artifacts/:id/:name?", (c) =>
  downloadArtifact(c.var.db, c.req.param("id"), c.req.param("name")),
);

chatRoutes.get("/artifacts/:id/:name/versions", async (c) =>
  c.json(
    await artifactHistory(c.var.db, c.req.param("id"), c.req.param("name")),
  ),
);
chatRoutes.get(
  "/artifacts/:id/:name/versions/:version{[1-9][0-9]{0,14}}",
  (c) =>
    downloadArtifact(
      c.var.db,
      c.req.param("id"),
      c.req.param("name"),
      Number(c.req.param("version")),
    ),
);
chatRoutes.put("/artifacts/:id/:name", async (c) => {
  const { id, name } = c.req.param();
  await updateArtifact(c.var.db, id, name, c.req.raw);
  return c.body(null, 204);
});

chatRoutes.get("/sessions", (c) => forwardRun(c.env.CHAT_RUNS, c.req.raw));
chatRoutes.on(["GET", "POST"], "/sessions/:id{[a-f0-9]{24}}/branches", (c) =>
  forwardRun(c.env.CHAT_RUNS, c.req.raw),
);
chatRoutes.get("/sessions/:id{[a-f0-9]{24}}/originals/:path?", (c) =>
  forwardRun(c.env.CHAT_RUNS, c.req.raw),
);
const attachmentPath =
  "/sessions/:id{mascot|[a-f0-9]{24}}/attachments/:path{[a-f0-9]{16}}";
chatRoutes.on(
  "GET",
  [attachmentPath, `${attachmentPath}/pages/:page{[1-9][0-9]?}`],
  async (c) => {
    const { db, now } = c.var;
    const { id, path, page } = c.req.param();
    const sessionId =
      id === "mascot" ? await mascotSessionId(beijingDate(now)) : id;
    if (!page) return c.json(await readAttachment(db, sessionId, path));
    const image = await readImage(db, sessionId, path, Number(page));
    return new Response(Uint8Array.fromBase64(image.data), {
      headers: {
        "Content-Type": image.mimeType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);

chatRoutes.get("/sessions/:id{[a-f0-9]{24}}/overview", async (c) => {
  const session = c.req.param("id");
  const { runs, nextCursor } = await getChatTrajectory(
    c.var.db,
    session,
    c.req.query("before") ?? null,
  );
  const { results: outputs } = await c.var.db
    .prepare(
      `SELECT a.message_id AS messageId,a.name FROM ai_chat_artifacts a
 JOIN ai_chat_messages m ON m.id=a.message_id
 WHERE m.session_id=? AND m.role='assistant' AND m.id IN (SELECT value FROM json_each(?))
 ORDER BY m.created_at,m.rowid,a.name`,
    )
    .bind(session, JSON.stringify(runs.map((r) => r.id)))
    .all();
  return c.json({
    runs: runs.filter((run) => run.records.length).map(overviewRun),
    outputs,
    nextCursor,
  });
});

chatRoutes.get("/sessions/:id{[a-f0-9]{24}}/trajectory", async (c) => {
  return c.json(
    await getChatTrajectory(
      c.var.db,
      c.req.param("id"),
      c.req.query("before") ?? null,
    ),
  );
});

chatRoutes.get("/sessions/:id{[a-f0-9]{24}}", async (c) =>
  c.json(await getAiChatSession(c.var.db, c.req.param("id"))),
);

chatRoutes.patch("/sessions/:id{[a-f0-9]{24}}", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, [
    "title",
    "pinned",
    "persona",
    "providerId",
    "model",
    "includeContext",
  ]);
  const session = await updateAiChatSession(db, c.req.param("id"), body, stamp);
  if (session.space === "chat" && body.pinned !== undefined) {
    // The existing D1 update is authoritative. Forward only its validated
    // pin state, never replay the edit if the registry is unavailable.
    try {
      const result = await forwardRun(
        c.env.CHAT_RUNS,
        new Request(c.req.url, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pinned: session.pinned }),
        }),
      );
      if (!result.ok)
        console.warn("DSH 置顶同步失败", session.id, result.status);
    } catch {
      console.warn("DSH 置顶同步失败", session.id);
    }
  }
  return c.json(session);
});

chatRoutes.delete("/sessions/:id{[a-f0-9]{24}}", async (c) => {
  return forwardRun(c.env.CHAT_RUNS, c.req.raw);
});

chatRoutes.post("/send", async (c) => {
  const { db, now } = c.var;
  const request = c.req.raw;
  const body = await input(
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
    ],
    64 * 1024 + 6 * maxAttachmentBytes + maxMediaLength,
  );
  // Synchronous sends do not use branch permissions or the per-session lock.
  if (
    typeof body.sessionId === "string" &&
    /^[a-f0-9]{24}$/.test(body.sessionId)
  ) {
    const guard = await forwardRun(
      c.env.CHAT_RUNS,
      new Request(
        new URL("/direct-send?session=" + body.sessionId, request.url),
      ),
    );
    if (!guard.ok) return guard;
  }
  const format = chatResponseFormat(c.req.header("Accept"));
  if (format !== "json")
    return streamAiChatSend(
      db,
      body,
      now,
      cookieToken(request),
      c.env.SKILL_SANDBOX,
      request.signal,
      format === "trajectory",
      c.executionCtx,
    );
  return c.json(
    await sendAiChatMessage(
      db,
      body,
      now,
      { sessionToken: cookieToken(request), sandbox: c.env.SKILL_SANDBOX },
      request.signal,
    ),
  );
});

chatRoutes.delete("/send/:id{[a-f0-9]{32}}", async (c) => {
  const { db, now } = c.var;
  await cancelAiChatSend(db, c.req.param("id"), now);
  return c.body(null, 204);
});
