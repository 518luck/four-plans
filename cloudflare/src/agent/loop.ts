import type { ChatTurn } from "../chatSessions/turn";
import { clampMaxTokensToContext } from "@earendil-works/pi-ai/api/simple-options";
import type {
  AgentEventSink,
  AgentTool,
  AgentLoopConfig,
  StreamFn,
} from "@earendil-works/pi-agent-core";
import {
  contentText,
  normalizeContext,
  type TranscriptContext,
  type Api,
  type AssistantMessage,
  type ImageContent,
  type Message,
  type Model,
} from "@earendil-works/pi-ai";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";

import type { ChatTrajectory } from "../chatTrajectory";

import {
  LlmError,
  freezeMessage,
  MessageId,
  ReasoningEffortId,
  type GenerateOptions,
} from "@deepseek-ai/dsh-llm";
import { assistantMessage, type TextMessage } from "./messages.ts";
import { transientAgent } from "./runtime.ts";
import { checkToolNames, installTools } from "./tools.ts";
import { chatChunks } from "./stream.ts";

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
  withoutTools,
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
  turn?: ChatTurn;
  withoutTools?: (
    reply: AssistantMessage,
  ) => { system: string; stream: StreamFn } | undefined;
  recover?: (
    reply: AssistantMessage,
    withTools: boolean,
  ) => Promise<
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
  const temporary = turn
    ? undefined
    : await transientAgent(model.provider, model.id, signal);
  const agent = turn?.agent ?? temporary!.agent;
  const messages: Message[] = [
    {
      role: "user",
      content: images.length
        ? [{ type: "text", text: prompt }, ...images]
        : prompt,
      timestamp,
    },
  ];
  const attempt: { reply?: AssistantMessage } = {};
  const usage: AssistantMessage["usage"][] = [];
  let failed: unknown;
  let context: TranscriptContext;
  let maxTokens: number;
  const stop = () => agent.cancel({ kind: "user" });
  const cancelled = () => {
    if (!signal?.aborted) turn?.controller.abort();
  };
  try {
    const batch = installTools(agent, tools, refreshableTools, emit, messages);
    agent.ctx.on(
      "agent/request",
      async (event, next) => {
        const config = await next();
        if (event.agent !== agent) return config;
        event.signal.addEventListener("abort", cancelled, { once: true });
        try {
          batch.checkResult();
          const input = [...baseMessages(history, system), ...messages];
          const current = transformContext
            ? await transformContext(input, event.signal)
            : input;
          context = normalizeContext({
            messages: current.filter(
              (item): item is Message =>
                item.role === "system" ||
                item.role === "user" ||
                item.role === "assistant" ||
                item.role === "toolResult",
            ),
            tools,
          });
          const { contextWindow, maxTokens: limit } = model;
          // The SDK reserves 4096 tokens for estimation error. Small windows
          // already reserve a quarter for output when preparing input.
          maxTokens =
            contextWindow > 0 && contextWindow <= 4096
              ? Math.min(limit, Math.ceil(contextWindow / 4))
              : clampMaxTokensToContext(model, context, limit);
          lastInput = [...context.messages];
          trajectory?.begin(model.id, model.provider, tools, {
            ...requestOptions,
            maxTokens,
            tools: !!tools.length,
            engine: "DSH",
          });
          return { ...config, maxTokens };
        } catch (error) {
          failed = error;
          throw new Error("准备模型上下文失败");
        }
      },
      { global: true },
    );
    async function* dispatch(options: GenerateOptions) {
      attempt.reply = undefined;
      const events = await stream({ ...model, maxTokens }, context, {
        signal: options.signal,
      });
      yield* chatChunks(
        events,
        model.contextWindow,
        options.signal!,
        (event) => {
          if ("partial" in event)
            void emit({
              type: "message_update",
              message: event.partial,
              assistantMessageEvent: event,
            });
        },
        (message) => {
          attempt.reply = message;
          usage.push(message.usage);
          void emit({ type: "message_end", message });
          if (
            message.stopReason === "error" ||
            message.stopReason === "aborted"
          )
            return;
          batch.admit(message);
          messages.push(message);
        },
      );
    }
    agent.ctx.on(
      "llm/stream",
      (options, next) =>
        options.sessionId === agent.id ? dispatch(options) : next(),
      { global: true },
    );
    agent.ctx.on(
      "agent/request-error",
      async (event, next) => {
        const { reply } = attempt;
        if (
          event.agent !== agent ||
          !reply ||
          streamed ||
          contentText(reply.content) ||
          event.signal.aborted
        )
          return next();
        try {
          // Replace only the history prefix. DSH retries this step, preserving
          // the completed tool batch and the turn's duplicate-call guard.
          const reduced = await recover?.(reply, !!tools.length);
          if (reduced) {
            ({ history, system, transformContext } = reduced);
            return { kind: "retry" as const };
          }
          const plain = tools.length && !completed && withoutTools?.(reply);
          if (plain) {
            tools = [];
            ({ system, stream } = plain);
            transformContext = undefined;
            return { kind: "retry" as const, omitTools: true };
          }
        } catch (error) {
          failed = error;
        }
        return next();
      },
      { global: true },
    );
    let loopError: unknown;
    agent.ctx.on(
      "agent/error",
      (event) => {
        if (event.agent === agent) loopError = event.error;
      },
      { global: true },
    );
    const effort = requestOptions?.reasoningEffort;
    agent.model.select({
      provider: model.provider,
      model: model.id,
      ...(typeof effort === "string" && {
        reasoningEffort: ReasoningEffortId(effort === "none" ? "off" : effort),
      }),
    });
    signal?.throwIfAborted();
    signal?.addEventListener("abort", stop, { once: true });
    agent.followup(
      turn?.message ??
        freezeMessage({
          id: MessageId(crypto.randomUUID()),
          role: "user",
          source: { kind: "user" },
          content: [{ type: "text", text: prompt }],
        }),
    );
    await agent.whenIdle();
    if (failed) throw failed;
    // The caller maps the SDK response to its precise HTTP status and
    // distinguishes an empty reply from an exhausted output budget.
    if (
      loopError &&
      !signal?.aborted &&
      !(
        loopError instanceof LlmError &&
        (loopError.code === "ai_empty" ||
          attempt.reply?.stopReason === "error" ||
          attempt.reply?.stopReason === "aborted")
      )
    )
      throw loopError;
  } finally {
    signal?.removeEventListener("abort", stop);
    await temporary?.close();
  }
  const { reply } = attempt;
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
