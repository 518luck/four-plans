import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { ImageBlock } from "@deepseek-ai/dsh-llm/types";
import {
  AgentError,
  type AgentTool,
  type TurnContext,
  type TurnMessage,
  type ImageContent,
  type TextMessage,
} from "./messages.ts";
import {
  contentText,
  chatChunks,
  type AssistantMessage,
  type AssistantMessageEvent,
} from "./stream.ts";
import {
  contextTokens,
  inputContextCounts,
  type TransformContext,
} from "./context.ts";
import type { ChatTrajectory } from "../chatTrajectory";

import {
  createSystemMessage,
  createAssistantMessage,
  CONTEXT_WINDOW_EXCEEDED_CODE,
  LlmError,
  freezeMessage,
  MessageId,
  ReasoningEffortId,
  type GenerateOptions,
  type StreamChunk,
} from "@deepseek-ai/dsh-llm";
import { transientAgent } from "./runtime.ts";
import { checkToolNames, installTools } from "./tools.ts";
import { toStreamChunks } from "@deepseek-ai/dsh-llm-pi-ai";
import { assistantInput, requestInput } from "./request.ts";

export type ModelRoute = {
  provider: string;
  id: string;
  contextWindow: number;
  maxTokens: number;
};
type StreamFn = (
  model: ModelRoute,
  context: TurnContext,
  options: { signal?: AbortSignal },
) => AsyncIterable<AssistantMessageEvent>;

export type AgentRequest = {
  model: ModelRoute;
  stream?: StreamFn;
  install?: Parameters<typeof transientAgent>[3];
  transport?: (
    fetcher: typeof fetch,
    context: TurnContext,
    maxTokens: number,
  ) => typeof fetch;
  prompt: string;
  images?: ImageContent[];
  history?: TextMessage[];
  system?: string;
  tools?: AgentTool[];
  refreshableTools?: string[];
  transformContext?: TransformContext;
  projectImages?: TransformContext;
  signal?: AbortSignal;
  onDelta?: (delta: string) => void;
  trajectory?: ChatTrajectory;
  userImages?: ImageBlock[];
  controller?: AbortController;
  withoutTools?: (
    reply: AssistantMessage,
  ) => { system: string; stream?: StreamFn } | undefined;
  recover?: (
    reply: AssistantMessage,
    withTools: boolean,
    overflow: boolean,
  ) => Promise<
    | {
        history: TextMessage[];
        system: string;
        transformContext?: TransformContext;
      }
    | undefined
  >;
  requestOptions?: Record<string, string | number | boolean>;
  // Direct HTTP streams cannot take back deltas already sent to the client.
  // Background chat lets DSH retry the step and reset its unfinished attempt.
  retryAfterOutput?: boolean;
};

// Direct and scheduled sends use the same model hooks on an in-memory Agent.
export async function runAgent(request: AgentRequest) {
  const { model, signal, install, prompt } = request;
  const { agent, close } = await transientAgent(
    model.provider,
    model.id,
    signal,
    install,
  );
  try {
    const result = installModel(agent.ctx, agent, request);
    if (agent.inbox.nextTurn.length)
      throw new AgentError("pending_turn", "会话仍有待处理消息");
    agent.followup(
      freezeMessage({
        id: MessageId(crypto.randomUUID()),
        role: "user",
        source: { kind: "user" },
        content: [{ type: "text", text: prompt }],
      }),
    );
    await agent.whenIdle();
    return result();
  } finally {
    await close();
  }
}

export type AgentResult = Awaited<ReturnType<typeof runAgent>>;

// This plugin observes the official loop. Reading its result never starts a step.
export function installModel(
  ctx: Context,
  agent: Agent,
  {
    model,
    stream,
    transport,
    prompt,
    images = [],
    history = [],
    system,
    tools = [],
    refreshableTools = [],
    transformContext,
    projectImages,
    signal,
    onDelta,
    trajectory,
    userImages,
    controller,
    requestOptions,
    retryAfterOutput = true,
    recover,
    withoutTools,
  }: AgentRequest,
) {
  checkToolNames(tools);
  function baseMessages(history: TextMessage[], system?: string) {
    const messages: TurnMessage[] = history.map(({ role, content }) =>
      role === "assistant"
        ? createAssistantMessage({
            source: { model: model.id, provider: model.provider },
            content: [{ type: "text", text: content }],
          })
        : { role, content: [{ type: "text", text: content }] },
    );
    if (system) messages.unshift(createSystemMessage(system));
    return messages;
  }

  let completed = "";
  let streamed = "";
  let inputTokens = 0;
  let lastUsage = 0;
  function acceptText({ content }: AssistantMessage) {
    // Some providers deliver the complete text only at the end of a message.
    const full = contentText(content);
    if (full.length > streamed.length && full.startsWith(streamed))
      onDelta?.(full.slice(streamed.length));
    completed += full;
    streamed = "";
  }
  const messages: TurnMessage[] = [
    {
      role: "user",
      content: [{ type: "text", text: prompt }, ...(userImages ?? [])],
      images: userImages?.length ? undefined : images,
    },
  ];
  const attempt: { reply?: AssistantMessage; overflow: boolean } = {
    overflow: false,
  };
  const usage: AssistantMessage["usage"][] = [];
  let failed: unknown;
  let context: TurnContext;
  let maxTokens: number;
  const stop = () => agent.cancel({ kind: "user" }, { keepInbox: true });
  let loopError: unknown;
  const cancelled = () => {
    if (!signal?.aborted) controller?.abort();
  };

  const batch = installTools(
    ctx,
    agent,
    tools,
    refreshableTools,
    messages,
    trajectory,
    () => completed,
  );
  ctx.on("agent/request", async (event, next) => {
    const config = await next();
    event.signal.addEventListener("abort", cancelled, { once: true });
    try {
      batch.checkResult();
      const input = [...baseMessages(history, system), ...messages];
      const current = transformContext
        ? await transformContext(input, event.signal)
        : input;
      const { tools } = batch;
      context = {
        messages: projectImages
          ? await projectImages(current, event.signal)
          : current,
        tools: tools.map(({ name, description, parameters }) => ({
          name,
          description,
          parameters,
        })),
      };
      const { contextWindow, maxTokens: limit } = model;
      inputTokens = contextTokens(context, lastUsage);
      // The provider applies its own margin. Small windows reserve a quarter for output.
      maxTokens =
        contextWindow > 0 && contextWindow <= 4096
          ? Math.min(limit, Math.ceil(contextWindow / 4))
          : contextWindow > 0
            ? Math.min(limit, Math.max(1, contextWindow - inputTokens - 4096))
            : limit;
      trajectory?.begin(
        model.id,
        model.provider,
        tools,
        {
          ...requestOptions,
          maxTokens,
          tools: !!tools.length,
          engine: "DSH",
        },
        inputContextCounts(context.messages),
      );
      return { ...config, maxTokens };
    } catch (error) {
      failed = error;
      throw new Error("准备模型上下文失败", { cause: error });
    }
  });

  type Observe = (
    events: AsyncIterable<AssistantMessageEvent>,
  ) => AsyncIterable<AssistantMessageEvent>;
  let observe: Observe;
  ctx.on(
    "llm-pi-ai/request-hooks",
    (options, next) => {
      if (options.sessionId !== agent.id || options.purpose !== undefined)
        return next();
      return {
        ...next(),
        ...requestInput(context),
        observe,
      };
    },
    { global: true },
  );
  if (transport)
    ctx.on(
      "llm-pi-ai/request-fetch",
      (_provider, _ref, options, next) => {
        const fetcher = next();
        if (options.sessionId !== agent.id || options.purpose !== undefined)
          return fetcher;
        if (!fetcher)
          throw new AgentError(
            "provider_changed",
            "模型供应商已变更，请重新发送",
          );
        return transport(fetcher, context, maxTokens);
      },
      { global: true, prepend: true },
    );
  async function* dispatch(
    options: GenerateOptions,
    next: () => AsyncIterable<StreamChunk>,
  ) {
    attempt.reply = undefined;
    attempt.overflow = false;
    // Text deltas belong to one attempt. A retried step must not inherit the
    // failed attempt's partial reply when it reports its own deltas.
    streamed = "";
    const events =
      stream &&
      (await stream({ ...model, maxTokens }, context, {
        signal: options.signal,
      }));
    yield* chatChunks(
      (tap) => {
        observe = tap;
        return events
          ? toStreamChunks(tap(events), model.contextWindow, options.signal)
          : next();
      },
      options.signal!,
      (event) => {
        trajectory?.update(event);
        if (event.type === "text_delta") {
          streamed += event.delta;
          onDelta?.(event.delta);
        }
      },
      (message, failure, replayState) => {
        attempt.reply = message;
        attempt.overflow = failure === CONTEXT_WINDOW_EXCEEDED_CODE;
        usage.push(message.usage);
        trajectory?.finishMessage(message, !!failure);
        if (failure) return;
        try {
          batch.admit(message);
        } catch (error) {
          failed = error;
          throw error;
        }
        acceptText(message);
        messages.push(assistantInput(message, replayState));
        lastUsage = message.usage.totalTokens;
      },
    );
  }
  ctx.on(
    "llm/stream",
    (options, next) =>
      options.sessionId === agent.id && options.purpose === undefined
        ? dispatch(options, next)
        : next(),
    { global: true },
  );
  ctx.on(
    "agent/request-finish",
    async (event, next) => {
      if (event.reason.kind !== "error" && event.reason.kind !== "aborted")
        return next();
      const { reply } = attempt;
      // A direct HTTP stream has already delivered these deltas. Retrying the
      // step would append the same visible text a second time, so fail now.
      if (!retryAfterOutput && streamed) return;
      if (
        !reply ||
        streamed ||
        contentText(reply.content) ||
        event.signal.aborted
      )
        return next();
      try {
        // Replace only the history prefix. DSH retries this step, preserving
        // the completed tool batch and the turn's duplicate-call guard.
        const reduced = await recover?.(
          reply,
          !!batch.tools.length,
          attempt.overflow,
        );
        if (reduced) {
          ({ history, system, transformContext } = reduced);
          lastUsage = 0;
          return { kind: "retry" as const };
        }
        const plain = batch.tools.length && !completed && withoutTools?.(reply);
        if (plain) {
          batch.disable();
          ({ system, stream } = plain);
          lastUsage = 0;
          transformContext = undefined;
          return { kind: "retry" as const, omitTools: true };
        }
      } catch (error) {
        failed = error;
        // Business recovery failed. Do not hand the stale request to the
        // generic provider retry policy.
        return;
      }
      return next();
    },
    // The provider retry executor is mounted on the host. Run four-plans'
    // overflow and tool-refusal recovery first; it falls through to that
    // executor only when it does not decide to retry itself.
    { prepend: true },
  );
  ctx.on("agent/error", (event) => {
    loopError = event.error;
  });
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
  ctx.effect(() => () => signal?.removeEventListener("abort", stop));
  if (agent.inbox.nextStep.length)
    throw new AgentError("pending_step", "会话仍有待处理消息");
  return function result() {
    if (failed) throw failed;
    if (loopError instanceof LlmError && !attempt.reply && !signal?.aborted) {
      throw new AgentError(
        "loop_failed",
        ["NO_ADAPTER", "MISSING_CREDENTIAL"].includes(loopError.code)
          ? "模型供应商配置已变更，请重新选择"
          : "模型请求未完成，请重试",
        { cause: loopError },
      );
    }
    // The caller maps the SDK response to its precise HTTP status and
    // distinguishes an empty reply from an exhausted output budget.
    if (
      loopError &&
      !signal?.aborted &&
      !(
        loopError instanceof LlmError &&
        (attempt.overflow ||
          loopError.code === "ai_empty" ||
          attempt.reply?.stopReason === "error" ||
          attempt.reply?.stopReason === "aborted")
      )
    )
      throw loopError;
    const { reply } = attempt;
    // Use the actual final request after any tool results and context trimming.
    const contextUsage = {
      tokens:
        reply?.usage.totalTokens ||
        inputTokens +
          (reply
            ? contextTokens({
                messages: [assistantInput(reply, undefined)],
                tools: [],
              })
            : 0),
      estimated: !reply?.usage.totalTokens,
    };
    // A preamble from an earlier tool turn cannot stand in for the answer.
    const emptyReply =
      reply &&
      (reply.stopReason === "stop" || reply.stopReason === "length") &&
      !contentText(reply.content).trim();
    return {
      reply,
      overflow: attempt.overflow,
      cause: loopError,
      usage,
      contextUsage,
      text: emptyReply ? "" : completed + streamed,
    };
  };
}
