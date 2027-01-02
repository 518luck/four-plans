import type { Context } from "@deepseek-ai/cordis";
import {
  serveRemoteStreams,
  TypertGatewayError,
  type TypertRemoteEventFrame,
} from "@deepseek-ai/dsh-api-gateway";
import { REMOTE_EVENT_STREAM_ENDPOINT } from "@deepseek-ai/dsh-api-gateway/stream-protocol";
import type { SessionId } from "@deepseek-ai/dsh-session";
import type { RunNotice } from "../../../shared/chatRuns";
import { httpErrorFields, type Env } from "../http";
import { logger } from "../../../shared/logger";
import { cookieToken, hash } from "../auth";

// An idle Agent can be released after a batch. Only a durable deletion
// removes a conversation from the browser catalog.
export function installBrowserEvents(ctx: Context) {
  let send: ((event: string, ...args: unknown[]) => void) | undefined;
  ctx.effect(() =>
    ctx.typertGateway.registerRemoteEvents(
      (signal) =>
        new ReadableStream<TypertRemoteEventFrame>({
          start(queue) {
            function emit(event: string, ...args: unknown[]) {
              if (!signal.aborted) queue.enqueue({ event, args });
            }
            ctx.on("api-session/added", (row) =>
              emit("api-session/added", row),
            );
            ctx.on("api-session/status", (id, running) =>
              emit("api-session/status", id, running),
            );
            ctx.on("api-session/activity", (id, time) =>
              emit("api-session/activity", id, time),
            );
            ctx.on("api-session/error", (id, message) =>
              emit("api-session/error", id, message),
            );
            send = emit;
            signal.addEventListener("abort", () => queue.close(), {
              once: true,
            });
          },
        }),
      { home: "" },
    ),
  );
  return {
    removed: (id: SessionId) => send?.("api-session/removed", id),
    // Remote Events require lossless JSON. Drop optional undefined fields
    // and detach the public record before its next in-place progress update.
    notify: (notice: RunNotice) =>
      send?.("chat/run", JSON.parse(JSON.stringify(notice))),
  };
}

// Preserve the upstream mux's frame validation, stream budgets, cancellation
// and ordered writer. Workerd owns upgrades, control frames and compression.
function workerSocket(
  socket: WebSocket,
  expired: () => boolean,
): Parameters<typeof serveRemoteStreams>[0] {
  return {
    get readyState() {
      return socket.readyState;
    },
    get bufferedAmount() {
      return "bufferedAmount" in socket ? Number(socket.bufferedAmount) : 0;
    },
    once(event, fn) {
      socket.addEventListener(event, fn, { once: true });
    },
    on(event, fn) {
      if (event === "message")
        socket.addEventListener("message", (ev) =>
          fn(ev.data, typeof ev.data !== "string"),
        );
    },
    close(code, reason) {
      socket.close(code, reason);
    },
    terminate() {
      socket.close(1011, "Connection error");
    },
    send(text, _options, done) {
      if (expired()) {
        socket.close(1008, "Login expired");
        return done(new Error("Login expired"));
      }
      try {
        socket.send(text);
        done();
      } catch (error) {
        done(error as Error);
      }
    },
  };
}

const services = new Set([
  "session/list",
  "session/events",
  "session/page",
  "session/search",
  "session/projections",
  "session/state",
]);
const streams = new Set([
  REMOTE_EVENT_STREAM_ENDPOINT,
  "session/control",
  "session/follow",
]);

// DSH stream payloads carry the session/run identity inside args.request.
// Keep only stable string identifiers so stream failures can be correlated.
function streamIdentity(payload: unknown) {
  const record = (value: unknown): Record<string, unknown> | undefined =>
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  const root = record(payload);
  const args = record(root?.args) ?? root;
  const request = record(args?.request) ?? args;
  const sessionId = request?.sessionId;
  const requestId = request?.requestId;
  return {
    ...(typeof sessionId === "string" && sessionId && { sessionId }),
    ...(typeof requestId === "string" && requestId && { requestId }),
  };
}

// The outer Hono router has authenticated the single account before passing
// its request to this account's Durable Object. Never proxy arbitrary RPC.
export async function browserSession(
  ctx: Context,
  request: Request,
  env: Env,
  browsers: Map<WebSocket, string>,
  httpRequestId?: string,
) {
  const url = new URL(request.url);
  const endpoint = url.pathname.slice("/api/chat/dsh/api/".length);
  if (request.method === "POST" && services.has(endpoint)) {
    url.pathname = "/api/" + endpoint;
    return ctx.connection
      .createSharedFetchHandler("/api")
      .fetch(new Request(url, request), ctx.connection.browserPeer);
  }
  if (
    endpoint !== "remote.mux" ||
    request.method !== "GET" ||
    request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
  )
    return new Response(null, { status: 404 });
  if (request.headers.get("Origin") !== url.origin)
    return new Response(null, { status: 403 });
  const tokenHash = await hash(cookieToken(request));
  const login = await env.DB.withSession("first-primary")
    .prepare("SELECT expires_at FROM sessions WHERE token_hash=?")
    .bind(tokenHash)
    .first<{ expires_at: string }>();
  if (!login) return new Response(null, { status: 401 });
  const expiresAt = Date.parse(login.expires_at);
  const expired = () =>
    new Date(env.TEST_NOW || Date.now()).getTime() >= expiresAt;
  if (expired()) return new Response(null, { status: 401 });
  const [client, server] = Object.values(new WebSocketPair());
  const peer = ctx.connection.createPeer({
    principal: { kind: "owner" },
    interactions: "answer",
  });
  const wire = ctx.typertGateway.wireStream;
  server.accept();
  browsers.set(server, tokenHash);
  server.addEventListener("close", () => browsers.delete(server), {
    once: true,
  });
  void serveRemoteStreams(
    workerSocket(server, expired),
    async (endpoint, payload, uplink, control) => {
      if (!streams.has(endpoint))
        throw new TypertGatewayError(
          "gateway/method-unavailable",
          endpoint,
          "Unsupported chat stream",
        );
      if (expired()) {
        server.close(1008, "Login expired");
        throw new Error("Login expired");
      }
      // The DSH client requests activation on follow. A read must never take
      // the writer lease needed by the next AgentLoop driver.
      if (
        endpoint === "session/follow" &&
        payload &&
        typeof payload === "object" &&
        "args" in payload
      ) {
        const args = payload.args;
        if (
          args &&
          typeof args === "object" &&
          "request" in args &&
          args.request &&
          typeof args.request === "object" &&
          "activate" in args.request &&
          args.request.activate === true
        )
          args.request.activate = false;
      }
      const failed = (error: unknown) => {
        // Cancellation, expiry and a disconnected browser are expected silence.
        if (control.signal.aborted || expired()) return;
        if (server.readyState !== WebSocket.OPEN) return;
        logger.warn({
          event: "chat.session_stream_failed",
          endpoint,
          ...(httpRequestId && { httpRequestId }),
          ...streamIdentity(payload),
          ...httpErrorFields(error),
        });
      };
      try {
        const source = await wire.open(
          endpoint,
          payload,
          uplink,
          peer,
          control.signal,
        );
        // The mux delivers iteration/open failures as an error frame and
        // resolves normally, so log them at the stream boundary.
        return (async function* () {
          try {
            yield* source;
          } catch (error) {
            failed(error);
            throw error;
          }
        })();
      } catch (error) {
        failed(error);
        throw error;
      }
    },
    wire.failure,
  )
    .catch((error) => {
      if (!expired() && server.readyState === WebSocket.OPEN) {
        const endpoint =
          error instanceof TypertGatewayError ? error.endpoint : undefined;
        logger.warn({
          event: "chat.session_stream_failed",
          ...(endpoint && { endpoint }),
          ...(httpRequestId && { httpRequestId }),
          ...httpErrorFields(error),
        });
      }
      server.close(1011, "Session stream failed");
    })
    .finally(() => peer.dispose());
  return new Response(null, { status: 101, webSocket: client });
}
