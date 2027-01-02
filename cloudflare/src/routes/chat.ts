import { overviewRun } from "../../../shared/chatOverview";
import { upstreamError } from "../upstream";
import { errorFields, logger } from "../../../shared/logger";
import { Hono } from "hono";
import { chatDocRoutes } from "./chatDocs";
import { chatHostArtifactsRoutes } from "./chatHostArtifacts";
import { type ApiEnv } from "../http";
import { downloadArtifact, updateArtifact } from "../chatArtifacts";
import { imageResponse, readAttachment, readImage } from "../chatAttachments";
import { beijingDate } from "../../../shared/planDates.mjs";
import { input } from "../auth";
import { mascotSessionId } from "../mascotConversation";
import {
  cancelAiChatSend,
  getAiChatSession,
  getChatTrajectory,
  updateAiChatSession,
} from "../aiChat";

export const chatRoutes = new Hono<ApiEnv>();
chatRoutes.route("/", chatDocRoutes);
chatRoutes.route("/", chatHostArtifactsRoutes);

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

chatRoutes.on(["GET", "PATCH"], "/runtime-plugins", (c) =>
  forwardRun(c.env.CHAT_RUNS, c.req.raw),
);

chatRoutes.on(["POST", "GET", "DELETE"], ["/runs", "/runs/*"], (c) =>
  forwardRun(c.env.CHAT_RUNS, c.req.raw),
);

chatRoutes.get("/artifacts/:id/:name?", (c) =>
  downloadArtifact(
    c.var.db,
    c.env.FILES,
    c.req.param("id"),
    c.req.param("name"),
  ),
);
chatRoutes.put("/artifacts/:id/:name", async (c) => {
  const { id, name } = c.req.param();
  await updateArtifact(c.var.db, c.env.FILES, id, name, c.req.raw);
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
    if (!page)
      return c.json(await readAttachment(db, c.env.FILES, sessionId, path));
    return imageResponse(
      await readImage(db, c.env.FILES, sessionId, path, Number(page)),
    );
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
      `SELECT messageId,name FROM (
 SELECT a.message_id AS messageId,a.name AS name,m.created_at AS created,m.rowid AS position
 FROM ai_chat_artifacts a JOIN ai_chat_messages m ON m.id=a.message_id
 WHERE m.session_id=? AND m.role='assistant' AND m.id IN (SELECT value FROM json_each(?))
 UNION
 SELECT s.message_id,s.name,m.created_at,m.rowid
 FROM ai_chat_spills s JOIN ai_chat_messages m ON m.id=s.message_id
 WHERE m.session_id=? AND m.role='assistant' AND m.id IN (SELECT value FROM json_each(?))
 ) ORDER BY created,position,name`,
    )
    .bind(
      session,
      JSON.stringify(runs.map((r) => r.id)),
      session,
      JSON.stringify(runs.map((r) => r.id)),
    )
    .all();
  return c.json({
    turnIds: runs.map((r) => r.id),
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
  const syncPinned = body.pinned !== undefined;
  const syncTitle = body.title !== undefined;
  if (session.space === "chat" && (syncPinned || syncTitle)) {
    // The existing D1 update is authoritative. Forward only its validated
    // pin state or title, never replay the edit if the registry is unavailable.
    try {
      const result = await forwardRun(
        c.env.CHAT_RUNS,
        new Request(c.req.url, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(syncPinned && { pinned: session.pinned }),
            ...(syncTitle && { title: session.title }),
          }),
        }),
      );
      if (!result.ok) {
        const { cause, ...details } = await upstreamError(result);
        logger.warn({
          event:
            syncTitle && !syncPinned
              ? "chat.title_sync_failed"
              : "chat.pin_sync_failed",
          sessionId: session.id,
          status: result.status,
          ...details,
          ...(cause !== undefined && errorFields(cause)),
        });
      }
    } catch (error) {
      logger.warn({
        event:
          syncTitle && !syncPinned
            ? "chat.title_sync_failed"
            : "chat.pin_sync_failed",
        sessionId: session.id,
        ...errorFields(error),
      });
    }
  }
  return c.json(session);
});

chatRoutes.delete("/sessions/:id{[a-f0-9]{24}}", async (c) => {
  return forwardRun(c.env.CHAT_RUNS, c.req.raw);
});

chatRoutes.post("/send", (c) => forwardRun(c.env.CHAT_RUNS, c.req.raw));

chatRoutes.delete("/send/:id{[a-f0-9]{32}}", async (c) => {
  const { db, now } = c.var;
  await cancelAiChatSend(db, c.req.param("id"), now);
  return c.body(null, 204);
});
