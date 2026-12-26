import type { Context } from "@deepseek-ai/cordis";
import TypertGateway from "@deepseek-ai/dsh-api-gateway";
import RemoteAccess from "@deepseek-ai/dsh-api-remote-access";
import { TYPERT as access } from "@deepseek-ai/dsh-api-remote-access/typert";
import type {
  SessionPromptRequest,
  SessionUpdateQueueRequest,
} from "@deepseek-ai/dsh-api-session-controller/types";
import SessionController from "@deepseek-ai/dsh-api-session-controller";
import { TYPERT as session } from "@deepseek-ai/dsh-api-session-controller/typert";
import { TYPERT as uploads } from "@deepseek-ai/dsh-client-file-upload/typert";
import { TYPERT as commands } from "@deepseek-ai/dsh-commands/typert";
import LocalFileSystem from "@deepseek-ai/dsh-fs-local";
import { TYPERT as llm } from "@deepseek-ai/dsh-llm/typert";
import SessionTitle from "@deepseek-ai/dsh-session-title";
import SkillRegistry from "@deepseek-ai/dsh-skill";
import WorkingDirectory from "@deepseek-ai/dsh-working-directory";
import TypertRegistry, {
  type TypertContribution,
} from "@deepseek-ai/dsh-typert-registry";

export async function installController(ctx: Context, cwd: string) {
  // Only the in-process connection can dispatch these methods. Never mount
  // its file routes or owner peer on the public chat router.
  await ctx.plugin(LocalFileSystem, { cwd });
  await ctx.plugin(WorkingDirectory, { defaultDirectory: cwd });
  await ctx.plugin(SkillRegistry, {});
  // Use the upstream title bounds without installing another model provider.
  await ctx.plugin(SessionTitle, {
    fallbackMaxWords: 8,
    fallbackMaxBytes: 96,
    maxTitleBytes: 120,
  });
  await ctx.plugin(TypertRegistry);
  // Generated package faces carry the codecs, resource readers and invocation
  // descriptors together. Their public declaration deliberately exports unknown.
  for (const face of [access, commands, uploads, llm, session])
    ctx.typert.register(face as TypertContribution);
  await ctx.plugin(RemoteAccess);
  await ctx.plugin(TypertGateway, {});
  await ctx.plugin(SessionController, {});
  if (!ctx.get("sessionController"))
    throw new Error("DSH Session Controller 未启动");
}

// Keep writes inside the trusted Worker. Browsers have only the read gateway.
export function sessionCommand(
  ctx: Context,
  ...[method, request, signal]:
    | [
        "prompt",
        Omit<SessionPromptRequest, "requestId"> & { requestId: string },
        AbortSignal,
      ]
    | ["updateQueue", SessionUpdateQueueRequest]
) {
  return ctx.typertGateway.invoke({
    peer: ctx.connection.browserPeer,
    namespace: "session",
    method,
    args: { request },
    signal,
  });
}
