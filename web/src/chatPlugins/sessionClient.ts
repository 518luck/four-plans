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
    fetch: (path, init) => fetch("/api/chat/dsh/" + path, init),
  };
}
