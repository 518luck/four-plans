import type { PiTurn } from "../chatSessions/piTurn";
import { clampMaxTokensToContext } from "@earendil-works/pi-ai/api/simple-options";
import {
  runAgentLoop,
  runAgentLoopContinue,
  type AgentEventSink,
  type AgentTool,
  type AgentLoopConfig,
  type StreamFn,
} from "@earendil-works/pi-agent-core";
import {
  contentText,
  type Api,
  type AssistantMessage,
  type ImageContent,
  type Message,
  type Model,
} from "@earendil-works/pi-ai";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";

import type { ChatTrajectory } from "../chatTrajectory";

export class AgentError extends Error {}

function callKey(name: string, args: unknown) {
  return JSON.stringify([name, args], (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}

export function checkToolNames(tools: AgentTool[], names = new Set<string>()) {
  for (const { name } of tools) {
    if (names.has(name)) throw new AgentError(`工具名称重复：${name}`);
    names.add(name);
  }
}

export type TextMessage = { role: "user" | "assistant"; content: string };

export function assistantMessage(
  model: Model<Api>,
  text: string,
): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
  };
}

export async function runAgent({
  model,
  stream,
  prompt,
  images = [],
  history = [],
  system,
  tools = [],
  refreshableTools = [],
  transformContext,
  signal,
  onDelta,
  trajectory,
  turn,
  requestOptions,
  recover,
}: {
  model: Model<Api>;
  stream: StreamFn;
  prompt: string;
  images?: ImageContent[];
  history?: TextMessage[];
  system?: string;
  tools?: AgentTool[];
  refreshableTools?: string[];
  transformContext?: AgentLoopConfig["transformContext"];
  signal?: AbortSignal;
  onDelta?: (delta: string) => void;
  trajectory?: ChatTrajectory;
  turn?: PiTurn;
  recover?: (reply: AssistantMessage) => Promise<
    | {
        history: TextMessage[];
        system: string;
        transformContext: AgentLoopConfig["transformContext"];
      }
    | undefined
  >;
  requestOptions?: Record<string, string | number | boolean>;
}) {
  checkToolNames(tools);
  const timestamp = Date.now();
  function baseMessages(history: TextMessage[], system?: string) {
    const messages: Message[] = history.map(({ role, content }) =>
      role === "assistant"
        ? assistantMessage(model, content)
        : { role, content, timestamp },
    );
    if (system)
      messages.unshift({ role: "system", content: system, timestamp });

    return messages;
  }

  let completed = "";
  let streamed = "";
  let lastInput: readonly Message[] = [];
  const emit: AgentEventSink = (event) => {
    turn?.receive(event);
    trajectory?.receive(event, completed);
    if (event.type === "message_update") {
      const update = event.assistantMessageEvent;
      if (update.type === "text_delta") {
        streamed += update.delta;
        onDelta?.(update.delta);
      }
    }
    if (event.type !== "message_end" || event.message.role !== "assistant")
      return;
    const { content, stopReason } = event.message;
    if (stopReason === "error" || stopReason === "aborted") return;

    // Some providers deliver the complete text only at the end of a message.
    const full = contentText(content, "");
    if (full.length > streamed.length && full.startsWith(streamed))
      onDelta?.(full.slice(streamed.length));
    completed += full;
    streamed = "";
  };
  const request: StreamFn = (activeModel, context, options) => {
    // Pi reserves 4096 tokens for estimation error. Tiny windows already
    // reserve a quarter for output when preparing input.
    const { contextWindow, maxTokens: limit } = activeModel;
    const maxTokens =
      contextWindow > 0 && contextWindow <= 4096
        ? Math.min(limit, Math.ceil(contextWindow / 4))
        : clampMaxTokensToContext(activeModel, context, limit);
    const requestSettings = { ...requestOptions, maxTokens };
    turn?.begin(activeModel, context, requestSettings);
    trajectory?.begin(
      activeModel.id,
      activeModel.provider,
      tools,
      requestSettings,
    );
    lastInput = [...context.messages];
    return stream({ ...activeModel, maxTokens }, context, options);
  };
  // Shared by parallel calls and overflow recovery, reset on the next user turn.
  const attempts = new Map<
    string,
    {
      batch: AssistantMessage;
      count: number;
      failed: boolean;
      warned?: boolean;
      result?: string;
      skillPage?: string;
    }
  >();
  const config: AgentLoopConfig = {
    beforeToolCall: async ({ toolCall, args, assistantMessage }) => {
      const key = callKey(toolCall.name, args);
      const prior = attempts.get(key);
      // A compacted page is still in Pi's transcript, but the model can no longer use it.
      const page = prior?.skillPage;
      const reread =
        page !== undefined &&
        !lastInput.some(
          (m) =>
            m.role === "toolResult" &&
            m.toolName === "load_skill" &&
            contentText(m.content) === page,
        );
      if (
        prior &&
        (prior.batch === assistantMessage ||
          prior.count >= 2 ||
          (!prior.failed &&
            !reread &&
            !refreshableTools.includes(toolCall.name)))
      ) {
        // Give the model a chance to correct a repeat across turns. Pi stops
        // only if every call in a batch asks to terminate.
        const terminate = prior.warned;
        if (prior.batch !== assistantMessage) prior.warned = true;
        return {
          block: true,
          terminate,
          reason:
            "已拦截本轮重复调用。请使用已有结果，信息不足时说明缺口或调整查询条件。",
        };
      }
      attempts.set(key, {
        batch: assistantMessage,
        count: (prior?.count ?? 0) + 1,
        failed: false,
        result: prior?.result,
      });
    },
    afterToolCall: async ({ toolCall, args, isError, result }) => {
      const attempt = attempts.get(callKey(toolCall.name, args));
      if (!attempt) return;
      attempt.failed = isError;
      if (isError) return;
      if (toolCall.name === "load_skill" && result.content[0]?.type === "text")
        attempt.skillPage = result.content[0].text;
      if (!refreshableTools.includes(toolCall.name)) return;
      const text = JSON.stringify(result.content);
      if (attempt.result === text)
        return {
          content: [
            {
              type: "text",
              text: "复查结果与上次完全相同，请使用上一份结果。",
            },
          ],
        };
      attempt.result = text;
    },
    model,
    transformContext,
    convertToLlm: (items) =>
      items.filter(
        (item): item is Message =>
          item.role === "system" ||
          item.role === "user" ||
          item.role === "assistant" ||
          item.role === "toolResult",
      ),
  };
  const output = await runAgentLoop(
    [
      {
        role: "user",
        content: images.length
          ? [{ type: "text", text: prompt }, ...images]
          : prompt,
        timestamp,
      },
    ],
    { messages: baseMessages(history, system), tools },
    config,
    emit,
    signal,
    request,
  );
  const failed = output.at(-1);
  if (
    recover &&
    failed?.role === "assistant" &&
    !streamed &&
    !contentText(failed.content) &&
    !signal?.aborted
  ) {
    const next = await recover(failed);
    if (next && !signal?.aborted) {
      // Keep the current user input, tool declarations and completed tool results.
      // Only the rejected assistant message is removed. Never replay tool execution.
      const resumed = await runAgentLoopContinue(
        {
          messages: [
            ...baseMessages(next.history, next.system),
            ...output.slice(0, -1),
          ],
          tools,
        },
        { ...config, transformContext: next.transformContext },
        emit,
        signal,
        request,
      );
      output.push(...resumed);
    }
  }
  const last = output.at(-1);
  if (last?.role === "toolResult" && last.isError)
    throw new AgentError("模型仍在重复相同的工具请求，已停止本轮生成");
  const reply = last?.role === "assistant" ? last : undefined;
  const usage = output.flatMap((message) =>
    message.role === "assistant" ? [message.usage] : [],
  );
  // Use the actual final request after any tool results and context trimming.
  const contextUsage = estimateContextTokens(
    reply ? [...lastInput, reply] : lastInput,
  );
  // A preamble from an earlier tool turn cannot stand in for the answer.
  const emptyReply =
    reply &&
    (reply.stopReason === "stop" || reply.stopReason === "length") &&
    !contentText(reply.content).trim();
  return {
    reply,
    usage,
    contextUsage,
    text: emptyReply ? "" : completed + streamed,
  };
}
