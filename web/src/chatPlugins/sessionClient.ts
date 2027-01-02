import type { Context } from "@deepseek-ai/cordis";
import * as gateway from "@deepseek-ai/dsh-api-gateway/client";
import * as controller from "@deepseek-ai/dsh-api-session-controller/client";
import sessions from "@deepseek-ai/dsh-api-session-controller/remote";
import {
  installConnection,
  type ClientTransportHooks,
} from "@deepseek-ai/dsh-client-connection/client";
import * as uploads from "@deepseek-ai/dsh-client-file-upload/client";
import files from "@deepseek-ai/dsh-client-file-upload/remote";
import commands from "@deepseek-ai/dsh-commands/remote";
import subagents from "@deepseek-ai/dsh-subagent/remote";
import * as registry from "@deepseek-ai/dsh-typert-registry/client";
import { errorFields, logger } from "../../../shared/logger.ts";
import { routeTemplate } from "../requestRoute";

// The generated /remote entries are ESM. Vite resolves the official /client
// plugins to their packaged source instead of the DSH desktop module loader.
export async function installSessionClient(
  ctx: Context,
  transport: ClientTransportHooks,
) {
  installConnection(ctx, {
    interactions: "answer",
    location: globalThis.location,
    transport,
  });
  await ctx.plugin(registry);
  await ctx.plugin(gateway);
  for (const face of [commands, subagents, files, sessions])
    await ctx.remote.$mount(face);
  await ctx.plugin(uploads);
  await ctx.plugin(controller);
  if (!ctx.get("sessions")) throw new Error("会话客户端未启动");
}

export function browserTransport(): ClientTransportHooks {
  return {
    streamBaseUrl: new URL("/api/chat/dsh/", location.origin).href,
    fetch: async (path, init) => {
      const url = "/api/chat/dsh/" + String(path).replace(/^\/+/, "");
      const route = routeTemplate(url);
      const httpRequestId = crypto.randomUUID();
      const secrets = [url, typeof init.body === "string" ? init.body : ""];
      const headers: Record<string, string> =
        init.headers instanceof Headers
          ? Object.fromEntries(init.headers.entries())
          : { ...(init.headers as Record<string, string> | undefined) };
      for (const key of Object.keys(headers))
        if (key.toLowerCase() === "x-request-id") delete headers[key];
      headers["X-Request-Id"] = httpRequestId;
      let response: Response;
      try {
        response = await fetch(url, { ...init, headers });
      } catch (error) {
        if (!init.signal?.aborted)
          logger.warn({
            event: "chat.dsh_transport_failed",
            route,
            path: route,
            httpRequestId,
            reason: "network",
            ...errorFields(error, secrets),
          });
        throw error;
      }
      if (!response.ok) {
        if (!init.signal?.aborted)
          logger.warn({
            event: "chat.dsh_transport_failed",
            route,
            path: route,
            httpRequestId,
            status: response.status,
            reason: "http_error",
            ...errorFields(
              new Error(`DSH 传输失败：HTTP ${response.status}`),
              secrets,
            ),
          });
        return response;
      }
      if (!response.body) return response;
      const reader = response.body.getReader();
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const next = await reader.read();
            if (next.done) controller.close();
            else controller.enqueue(next.value);
          } catch (error) {
            if (!init.signal?.aborted)
              logger.warn({
                event: "chat.dsh_transport_failed",
                route,
                path: route,
                httpRequestId,
                reason: "read_failed",
                ...errorFields(error, secrets),
              });
            controller.error(error);
          }
        },
        cancel(reason) {
          return reader.cancel(reason);
        },
      });
      return new Response(stream, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    },
  };
}
