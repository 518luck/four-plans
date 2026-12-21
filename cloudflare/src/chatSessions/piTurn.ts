import {
  createStreamAttempt,
  runExternalTurn,
} from "@deepseek-ai/dsh-agent-loop";
import type { PendingFile } from "../chatAttachments";
import {
  createAssistantMessage,
  createToolResultMessage,
  freezeMessage,
  MessageId,
  ReasoningEffortId,
  ToolCallId,
  type ToolCallBlock,
} from "@deepseek-ai/dsh-llm";
import {
  ToolCallRecovery,
  type SessionSeq,
  type TurnEndReason,
} from "@deepseek-ai/dsh-session";
import { canonicalHeader, headerEquals } from "@deepseek-ai/dsh-session-store";
import type { AgentEvent, StreamFn } from "@earendil-works/pi-agent-core";
import {
  getCurrentTools,
  type AssistantMessage,
  type ToolResultMessage,
} from "@earendil-works/pi-ai";
import type { HttpError } from "../domain";
import type { OpenSession } from "./host";
import { displayToolText, displayJsonValue } from "./display";
import { PiStream } from "./piStream";

const append = { surfaceOp: "append" } as const;

// A ChatRuns request owns one DSH turn. Pi emits a turn per model call,
// including retries. Only a completed model + tool batch advances the step.
export async function startPiTurn(
  open: OpenSession,
  files: PendingFile[],
  requestId: string,
  prompt: string,
  controller: AbortController,
) {
  const { signal } = controller;
  const { session, model: selection, nextTurn: turn } = open;
  let uploads: Awaited<ReturnType<OpenSession["prepare"]>> | undefined;
  if (files.length) {
    try {
      uploads = await open.prepare(session, files, requestId, signal);
    } catch (error) {
      if (files.some((file) => file.originalStream)) {
        await open.close();
        throw error;
      }
      // Recording is observational. Preserve the original manifest if a
      // codec or the local object store fails, without retrying the Pi call.
      if (!signal.aborted) console.warn("DSH 附件记录失败", requestId);
    }
  }
  let step = 0;
  let active = false;
  let attempt: PiStream | undefined;
  let first = true;
  let maxTokens = false;
  let fault = false;
  const recovery = new ToolCallRecovery();
  const calls = new Map<string, ToolCallBlock>();
  const dispatched = new Map<string, SessionSeq>();

  function capture(fn: () => void) {
    if (fault) return;
    try {
      fn();
    } catch {
      fault = true;
      if (attempt && !attempt.live.ended) attempt.live.abandon();
      console.warn("DSH 事件转换失败", requestId);
    }
  }
  capture(() => session.append("turn/start", { turn }));

  function settle(
    reason: AssistantMessage["stopReason"],
    message?: AssistantMessage,
  ) {
    if (!attempt) return;
    const live = attempt.finish(reason, message);
    const { stream } = live;
    const interrupted = reason === "aborted";
    const content = interrupted ? live.interruptedBlocks() : live.blocks();
    if (
      live.finish.kind === "error" ||
      (interrupted && !content.length) ||
      (reason === "stop" &&
        !content.some((block) => block.type !== "text" || block.text.length))
    ) {
      live.settle(
        "assistant/attempt",
        () => session.append("assistant/attempt", { turn, step, stream }).seq,
      );
      attempt = undefined;
      return;
    }
    const config = session.requestHeader()!.config;
    const reply = createAssistantMessage({
      content,
      source: { provider: config.provider, model: config.model },
    });
    live.settle("assistant/message", () => {
      const event = session.append(
        "assistant/message",
        {
          turn,
          step,
          message: reply,
          stream,
          ...(live.usage && { usage: live.usage }),
          ...(interrupted && { interrupted: true }),
        },
        append,
      );
      recovery.observe(event);
      return event.seq;
    });
    attempt = undefined;
    maxTokens ||= reason === "length";
    for (const block of reply.content)
      if (block.type === "tool-call") calls.set(block.id, block);
  }

  function dispatch(id: string) {
    const call = calls.get(id);
    if (!call || dispatched.has(id)) return;
    const event = session.append("tool/call", {
      turn,
      step,
      callId: call.id,
      name: call.name,
      arguments: call.arguments,
    });
    recovery.observe(event);
    dispatched.set(id, event.seq);
  }

  function result(pi: ToolResultMessage) {
    const id = pi.toolCallId;
    // BlockAssembler excludes truncated, undispatched calls at max-tokens.
    if (!calls.has(id)) return;
    dispatch(id);
    const message = createToolResultMessage({
      callId: ToolCallId(id),
      isError: pi.isError,
      content: pi.content.flatMap((block) =>
        block.type === "text"
          ? [{ type: "text" as const, text: displayToolText(block.text) }]
          : [],
      ),
    });
    recovery.observe(
      session.append(
        "tool/result",
        {
          turn,
          step,
          message,
          ...(pi.isError && {
            error: { name: "PiToolError", code: "TOOL_ERROR" },
          }),
        },
        { ...append, sourceEventSeqs: [dispatched.get(id)!] },
      ),
    );
    calls.delete(id);
  }

  function endStep() {
    if (!active) return;
    for (const event of recovery.results()) {
      session.append("tool/result", event.data, {
        ...append,
        sourceEventSeqs: event.sourceEventSeqs,
      });
    }
    recovery.observe(session.append("step/end", { turn, step }));
    active = false;
    calls.clear();
    dispatched.clear();
  }

  return {
    // Keep Pi as the sole generation driver while exposing its activity to
    // registry consumers, including cancellation and whenIdle().
    run<T>(job: () => Promise<T>): Promise<T> {
      return runExternalTurn(open.agent, async (agentSignal) => {
        const stopPi = () => controller.abort();
        const stopAgent = () => {
          if (!agentSignal.aborted) open.cancel();
        };
        agentSignal.addEventListener("abort", stopPi, { once: true });
        signal.addEventListener("abort", stopAgent, { once: true });
        try {
          if (signal.aborted) stopAgent();
          return await job();
        } finally {
          agentSignal.removeEventListener("abort", stopPi);
          signal.removeEventListener("abort", stopAgent);
        }
      });
    },
    begin(
      activeModel: Parameters<StreamFn>[0],
      context: Parameters<StreamFn>[1],
      options: Record<string, string | number | boolean>,
    ) {
      if (signal.aborted) return;
      capture(() => {
        const { id: model, provider, contextWindow } = activeModel;
        const tools = getCurrentTools(context.messages);
        if (!active) {
          active = true;
          session.append("step/start", { turn, step: ++step });
          if (step === 1) {
            const source = {
              kind: "user" as const,
              ...(uploads && { rpcId: requestId }),
            };
            session.append(
              "user/message",
              freezeMessage({
                id: MessageId(requestId),
                role: "user",
                source,
                content: [
                  { type: "text", text: prompt },
                  ...(uploads?.content ?? []),
                ],
              }),
              append,
            );
            uploads?.binding.commit();
          }
        }
        const route = {
          provider,
          model,
          ...(typeof options.reasoningEffort === "string" && {
            reasoningEffort: ReasoningEffortId(
              options.reasoningEffort === "none"
                ? "off"
                : options.reasoningEffort,
            ),
          }),
        };
        selection.select(route);
        const header = canonicalHeader({
          config: {
            ...route,
            ...(typeof options.maxTokens === "number" && {
              maxTokens: options.maxTokens,
            }),
          },
          tools: tools.map(({ name, description, parameters }) => ({
            name,
            description,
            parameters: JSON.parse(displayJsonValue(parameters)),
          })),
        });
        const prior = session.requestHeader();
        if (first || !prior || !headerEquals(prior, header)) {
          session.append("request/header", {
            header,
            reason: !prior ? "initial" : first ? "resume" : "change",
          });
        }
        const previous = session.requestContext();
        if (
          previous?.model !== model ||
          previous.provider !== provider ||
          previous.contextWindow !== (contextWindow || undefined)
        ) {
          session.append("request/context", {
            provider,
            model,
            ...(contextWindow > 0 && { contextWindow }),
          });
        }
        first = false;
        attempt = new PiStream(createStreamAttempt(open.agent, turn, step));
      });
    },
    thinking(delta: string) {
      if (signal.aborted) return;
      capture(() => attempt?.thinking(delta));
    },
    receive(event: AgentEvent) {
      // Pi may send a blank terminal message or late provider data after
      // cancellation. Only the prefix delivered before abort is authoritative.
      if (signal.aborted) return;
      capture(() => {
        switch (event.type) {
          case "message_update":
            attempt?.update(event.assistantMessageEvent);
            break;
          case "message_end": {
            const pi = event.message;
            if (pi.role === "assistant") settle(pi.stopReason, pi);
            // Pi also sends tool_execution_end. Only message_end carries
            // the canonical model-facing result, in transcript order.
            if (pi.role === "toolResult") result(pi);
            break;
          }
          case "tool_execution_start":
            dispatch(event.toolCallId);
            break;
          case "turn_end":
            if (
              event.message.role === "assistant" &&
              event.message.stopReason !== "error"
            )
              endStep();
            break;
        }
      });
    },
    async finish(error?: HttpError) {
      // A conversion fault leaves an open bracket for native DSH recovery.
      // Preserve D1's outcome even if the secondary event log cannot flush.
      capture(() => {
        if (attempt) settle(error?.status === 499 ? "aborted" : "error");
        endStep();
        let reason: TurnEndReason = {
          kind: maxTokens ? "max-tokens" : "completed",
        };
        if (error?.status === 499)
          reason = { kind: "aborted", reason: { kind: "user" } };
        else if (error)
          reason = {
            kind: "error",
            error: {
              code: error.code,
              message: error.message,
              status: error.status,
            },
          };
        session.append("turn/end", { turn, reason });
      });
      uploads?.binding[Symbol.dispose]();
      try {
        await open.close();
      } catch {
        console.warn("DSH 会话刷新失败", requestId);
      }
    },
  };
}
export type PiTurn = Awaited<ReturnType<typeof startPiTurn>>;
