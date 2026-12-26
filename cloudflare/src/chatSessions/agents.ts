import type { Context } from "@deepseek-ai/cordis";
import AgentRegistry, { type AgentOptions } from "@deepseek-ai/dsh-agent";
import * as Checkpoints from "@deepseek-ai/dsh-session-checkpoint-policy";
import AgentDefaultModel from "@deepseek-ai/dsh-agent-default-model";
import { installLoop } from "../agent/runtime";
import { installLlm } from "./llm";
import { loadMascotSettings, saveMascotSettings } from "../assistant";

type Settings = Awaited<ReturnType<typeof loadMascotSettings>>;

// Use the account's existing chat preferences. A per-turn override must
// never write a new account default or retain provider credentials.
export async function installAgents(ctx: Context, db: D1Database) {
  let current: Pick<Settings, "providerId" | "model" | "agentReasoningEffort"> =
    { providerId: "", model: "" };
  function refresh({ providerId, model, agentReasoningEffort }: Settings) {
    current = { providerId, model, agentReasoningEffort };
  }
  refresh(await loadMascotSettings(db.withSession("first-primary")));
  new AgentDefaultModel(ctx, {
    provider: { get: () => current.providerId },
    model: { get: () => current.model },
    reasoningEffort: {
      get: () =>
        current.agentReasoningEffort === "none"
          ? "off"
          : current.agentReasoningEffort,
    },
    persist: async ({ provider, model, reasoningEffort }) => {
      const saved = await saveMascotSettings(
        db.withSession("first-primary"),
        { providerId: provider, model },
        new Date().toISOString(),
        reasoningEffort === "off" ? "none" : reasoningEffort,
      );
      refresh(saved);
    },
  });
  await ctx.plugin(AgentRegistry);
  const refreshProviders = await installLlm(ctx, db);
  await installLoop(ctx);
  await ctx.plugin(Checkpoints);
  return { refreshProviders, refreshDefaults: refresh };
}

// As in Session Controller, keep fallbacks live until a selection or
// request in the session takes precedence over these options.
export function agentOptions(
  ctx: Context,
  providerId: string,
  model: string,
): AgentOptions {
  const defaults = ctx.agentDefaultModel;
  return {
    get provider() {
      return providerId || defaults.currentSelection().provider;
    },
    get model() {
      return model || defaults.currentSelection().model;
    },
    get reasoningEffort() {
      const selection = defaults.currentSelection();
      if (
        this.provider === selection.provider &&
        this.model === selection.model
      )
        return selection.reasoningEffort;
      return undefined;
    },
  };
}
