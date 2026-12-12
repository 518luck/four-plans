import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { AiChatMessage } from "../../shared/contracts";
import { prepareChatSkills } from "./aiChatSkills";
import { chatTextTokens, messageTokens } from "./chatCompaction";
import { prepareBuiltInTools } from "./chatTools";
import { loadMcpConfig } from "./mcpConfig";
import { connectMcpTools } from "./mcpTools";

export async function prepareChatExtensions(
  db: Pick<D1Database, "prepare" | "batch">,
  {
    now,
    includeContext,
    inputBudget,
    signal,
  }: {
    now: Date;
    includeContext: boolean;
    inputBudget: number;
    signal?: AbortSignal;
  },
) {
  const [builtIns, skills, config] = await Promise.all([
    prepareBuiltInTools(db, now, includeContext),
    prepareChatSkills(db, inputBudget),
    loadMcpConfig(db),
  ]);
  const mcp = await connectMcpTools(config, signal);
  const candidates = [skills, builtIns, mcp].flatMap(({ tools, prompt }) =>
    tools.map((tool) => ({ tool, prompt })),
  );

  // Reserve each source's instructions only when one of its tools fits.
  function fit(
    system: string,
    content: string,
    history: Pick<AiChatMessage, "content">[],
  ) {
    const tools: AgentTool[] = [];
    const prompts = new Set<string>();
    let tokens = chatTextTokens(system, content, history);
    for (const { tool, prompt } of candidates) {
      const { name, description, parameters } = tool;
      const size =
        messageTokens(JSON.stringify({ name, description, parameters })) +
        (prompts.has(prompt) ? 0 : messageTokens(prompt));
      if (tokens + size > inputBudget) continue;
      tokens += size;
      tools.push(tool);
      prompts.add(prompt);
    }
    return { tools, tokens, systemWithTools: [system, ...prompts].join("\n") };
  }

  return { context: builtIns.context, fit, close: mcp.close };
}
