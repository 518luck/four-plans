import type { AgentTool } from "@earendil-works/pi-agent-core";
import { estimateTextTokens } from "@earendil-works/pi-ai/utils/estimate";
import type { TextMessage } from "./loop.ts";

export interface AgentExtension {
  system?: string;
  transformHistory?: (history: TextMessage[]) => TextMessage[];
  tools?: AgentTool[];
  // Tool instructions only belong on requests that actually expose these tools.
  toolPrompt?: string;
  close?: () => void | Promise<void>;
}

interface Turn {
  prompt: string;
  inputBudget: number;
  signal?: AbortSignal;
}

export type ExtensionSource = (
  turn: Turn,
) => AgentExtension | Promise<AgentExtension>;

export function messageTokens(text: string) {
  // Pi's average characters-per-token estimate is less conservative for Chinese.
  const otherText = text.replace(/\p{Script=Han}/gu, "");
  return 4 + text.length - otherText.length + estimateTextTokens(otherText);
}

function chatTextTokens(
  system: string,
  prompt: string,
  history: TextMessage[],
) {
  return (
    messageTokens(system) +
    messageTokens(prompt) +
    64 +
    history.reduce(
      (total, message) => total + messageTokens(message.content),
      0,
    )
  );
}

function compose(
  extensions: AgentExtension[],
  { prompt, inputBudget, signal }: Turn,
) {
  const baseSystem = extensions
    .map((ext) => ext.system)
    .filter(Boolean)
    .join("\n");
  const candidates = extensions.flatMap(
    ({ tools, toolPrompt }) =>
      tools?.map((tool) => ({ tool, prompt: toolPrompt })) ?? [],
  );

  // Reserve each source's instructions only when one of its tools fits.
  function fit(system: string, history: TextMessage[]) {
    const tools: AgentTool[] = [];
    const prompts = new Set<string>();
    let tokens = chatTextTokens(system, prompt, history);
    for (const { tool, prompt } of candidates) {
      const { name, description, parameters } = tool;
      const size =
        messageTokens(JSON.stringify({ name, description, parameters })) +
        (!prompt || prompts.has(prompt) ? 0 : messageTokens(prompt));
      if (tokens + size > inputBudget) continue;
      tokens += size;
      tools.push(tool);
      if (prompt) prompts.add(prompt);
    }
    return {
      tools,
      tokens,
      systemWithTools: [system, ...prompts].filter(Boolean).join("\n"),
    };
  }

  function prepare(history: TextMessage[] = [], extraSystem?: string) {
    for (const ext of extensions) {
      if (ext.transformHistory) history = ext.transformHistory(history);
    }
    const systemWithoutTools = [baseSystem, extraSystem]
      .filter(Boolean)
      .join("\n");
    const { tools, systemWithTools } = fit(systemWithoutTools, history);
    return {
      prompt,
      signal,
      history,
      tools,
      system: systemWithTools,
      systemWithoutTools,
    };
  }

  // Reserve room for tools before loading history, then fit again with the final messages.
  return {
    reserve: (history: TextMessage[]) => fit(baseSystem, history).tokens,
    prepare,
  };
}

// Acquire per request. A failed sibling must not leave a connected tool source open.
export async function withExtensions<T>(
  sources: ExtensionSource[],
  turn: Turn,
  run: (context: ReturnType<typeof compose>) => Promise<T>,
): Promise<T> {
  const results = await Promise.allSettled(
    sources.map(async (load) => load(turn)),
  );
  const active = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  try {
    const failure = results.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
    return await run(compose(active, turn));
  } finally {
    await Promise.allSettled(active.map(async (ext) => ext.close?.()));
  }
}
