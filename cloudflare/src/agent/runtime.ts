import { Context } from "@deepseek-ai/cordis";
import AgentRegistry from "@deepseek-ai/dsh-agent";
import AgentLoop from "@deepseek-ai/dsh-agent-loop";
import LlmRuntime from "@deepseek-ai/dsh-llm";
import { SessionId } from "@deepseek-ai/dsh-session";
import SessionData from "@deepseek-ai/dsh-session-data-persisted";
import SessionProjections from "@deepseek-ai/dsh-session-projection";
import SessionStore from "@deepseek-ai/dsh-session-store";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import * as NativeRegistry from "@deepseek-ai/dsh-tool-registry-native";
import ToolsService from "@deepseek-ai/dsh-tools";

export async function installLoop(ctx: Context) {
  await ctx.plugin(SystemPrompt, {});
  await ctx.plugin(ToolsService);
  await ctx.plugin(NativeRegistry, {});
  await ctx.plugin(AgentLoop, {});
}

// An Agent can survive multiple model calls, queued replies and pauses.
// Keep subscriptions alive only for the operation that installed them.
export async function withAgentPlugin(
  ctx: Context,
  name: string,
  apply: (scope: Context) => void,
  run: () => Promise<void>,
) {
  const plugin = ctx.plugin({ name, apply });
  try {
    await plugin;
    await run();
  } finally {
    await plugin.dispose();
  }
}

// Without a persistence service the official SessionData plugin uses its
// in-memory log. Direct sends keep their D1 owner and never join the chat list.
export async function transientAgent(
  provider: string,
  model: string,
  signal?: AbortSignal,
  install?: (ctx: Context) => Promise<void>,
) {
  const ctx = new Context();
  try {
    await ctx.plugin(SessionData);
    await ctx.plugin(SessionStore);
    await ctx.plugin(SessionProjections);
    await ctx.plugin(AgentRegistry);
    if (install) await install(ctx);
    else await ctx.plugin(LlmRuntime);
    await installLoop(ctx);
    const data = await ctx.sessionData.create(
      SessionId(crypto.randomUUID()),
      {},
      { signal },
    );
    const { agent } = await ctx.agents.createFromData(data, {
      mode: "create",
      agentOptions: { provider, model },
      signal,
    });
    return { agent, close: () => ctx.fiber.dispose() };
  } catch (error) {
    await ctx.fiber.dispose();
    throw error;
  }
}
