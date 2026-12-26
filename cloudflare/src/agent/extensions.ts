import type { AgentTool } from "./messages.ts";
import { logger } from "../../../shared/logger.ts";
import { httpErrorFields } from "../http.ts";
import {
  chatTextTokens,
  messageTokens,
  prepareContext,
  type ContextText,
} from "./context.ts";
import { checkToolNames } from "./tools.ts";
import { AgentError, type TextMessage } from "./messages.ts";

type History<T> = { history: T[]; summary: string };
export type HistoryFilter = <T extends TextMessage>(
  input: History<T>,
) => History<T>;

export interface AgentExtension {
  system?: string;
  context?: ContextText;
  transformHistory?: HistoryFilter;
  tools?: AgentTool[];
  // Tool instructions only belong on requests that actually expose these tools.
  toolPrompt?: string;
  close?: () => void | Promise<void>;
}

interface Turn {
  prompt: string;
  inputBudget: number;
  signal?: AbortSignal;
  prepareHistory?: (history: TextMessage[]) => TextMessage[];
}

type PrepareExtension = (
  turn: Turn,
) => AgentExtension | Promise<AgentExtension>;

// Local preparation runs in parallel. Outbound connections require a successful setup.
export type ExtensionSource = PrepareExtension | { connect: PrepareExtension };

function requiredSystem(
  extensions: AgentExtension[],
  { prompt, inputBudget }: Turn,
) {
  const baseSystem = extensions
    .map((ext) => ext.system)
    .filter(Boolean)
    .join("\n");
  if (chatTextTokens(baseSystem, prompt) > inputBudget)
    throw new AgentError(
      "context_overflow",
      "消息和角色指令超出模型的输入上限，请缩短内容或换用更大窗口的模型",
    );
  return baseSystem;
}

function compose(
  extensions: AgentExtension[],
  baseSystem: string,
  { prompt, inputBudget, signal, prepareHistory }: Turn,
) {
  const candidates = extensions.flatMap(
    ({ tools, toolPrompt }) =>
      tools?.map((tool) => ({ tool, prompt: toolPrompt })) ?? [],
  );

  // Reserve each source's instructions only when one of its tools fits.
  function fit(history: TextMessage[], admitted?: AgentTool[]) {
    const tools: AgentTool[] = [];
    const prompts = new Set<string>();
    let tokens = chatTextTokens(baseSystem, prompt, history);
    for (const { tool, prompt } of candidates) {
      if (admitted && !admitted.includes(tool)) continue;
      const { name, description, parameters } = tool;
      const size =
        messageTokens(JSON.stringify({ name, description, parameters })) +
        (!prompt || prompts.has(prompt) ? 0 : messageTokens(prompt));
      if (!admitted && tokens + size > inputBudget) continue;
      tokens += size;
      tools.push(tool);
      if (prompt) prompts.add(prompt);
    }
    return { tools, tokens, prompts };
  }

  const filterHistory: HistoryFilter = (input) => {
    for (const ext of extensions) {
      if (ext.transformHistory) input = ext.transformHistory(input);
    }
    return input;
  };

  function prepare(
    history: TextMessage[] = [],
    summary?: ContextText,
    admitted?: AgentTool[],
  ) {
    const filtered = filterHistory({ history, summary: summary?.text ?? "" });
    history = prepareHistory?.(filtered.history) ?? filtered.history;
    const { tools, tokens, prompts } = fit(history, admitted);
    const contexts = extensions.flatMap((ext) =>
      ext.context ? [ext.context] : [],
    );
    if (summary) contexts.unshift({ ...summary, text: filtered.summary });

    return {
      prompt,
      signal,
      tools,
      ...prepareContext(
        baseSystem,
        prompts,
        contexts,
        history,
        inputBudget - tokens,
      ),
    };
  }

  // Reserve room for tools before loading history, then fit again with the final messages.
  return {
    reserve: (history: TextMessage[]) => fit(history).tokens,
    filterHistory,
    prepare,
  };
}

// Acquire per request. A failed sibling must not leave a connected tool source open.
export async function withExtensions<T>(
  sources: ExtensionSource[],
  turn: Turn,
  run: (context: ReturnType<typeof compose>) => Promise<T>,
): Promise<T> {
  const extensions = await openExtensions(sources, turn);
  try {
    return await run(extensions);
  } finally {
    await extensions.close();
  }
}

export async function openExtensions(sources: ExtensionSource[], turn: Turn) {
  const local = sources.filter((source) => typeof source === "function");
  const results = await Promise.allSettled(
    local.map(async (load) => load(turn)),
  );
  const active = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  async function close() {
    const closed = await Promise.allSettled(
      active.map(async (ext) => ext.close?.()),
    );
    for (const result of closed)
      if (result.status === "rejected")
        logger.warn({
          event: "chat.extension_close_failed",
          ...httpErrorFields(result.reason, [turn.prompt]),
        });
  }
  try {
    const failure = results.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
    let system = requiredSystem(active, turn);
    const names = new Set<string>();
    for (const ext of active) checkToolNames(ext.tools ?? [], names);
    for (const source of sources) {
      if (typeof source === "function" || turn.signal?.aborted) continue;
      const ext = await source.connect(turn);
      active.push(ext);
      if (ext.system) system = requiredSystem(active, turn);
      checkToolNames(ext.tools ?? [], names);
    }
    return { ...compose(active, system, turn), close };
  } catch (error) {
    await close();
    throw error;
  }
}
