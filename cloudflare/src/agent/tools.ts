import type { ChatTrajectory } from "../chatTrajectory";
import type { Agent } from "@deepseek-ai/dsh-agent";
import {
  runToolCall,
  type AgentTool,
  type AgentToolCallOutcome,
  type ToolCallHooks,
} from "@earendil-works/pi-agent-core";
import type {
  AssistantMessage,
  Message,
  ToolCall,
} from "@earendil-works/pi-ai";
import { displayJsonValue, displayToolText } from "../chatSessions/display.ts";
import { AgentError } from "./messages.ts";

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

function watchdog(refreshableTools: string[]): ToolCallHooks {
  // Shared by parallel calls and overflow recovery, reset on the next user turn.
  const attempts = new Map<
    string,
    {
      batch: AssistantMessage;
      count: number;
      failed: boolean;
      warned?: boolean;
      result?: string;
    }
  >();
  return {
    beforeToolCall: async ({ toolCall, args, assistantMessage }) => {
      const key = callKey(toolCall.name, args);
      const prior = attempts.get(key);
      if (
        prior &&
        (prior.batch === assistantMessage ||
          prior.count >= 2 ||
          (!prior.failed && !refreshableTools.includes(toolCall.name)))
      ) {
        // Give the model a chance to correct a repeat across turns. Stop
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
      if (isError || !refreshableTools.includes(toolCall.name)) return;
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
  };
}

// DSH owns scheduling, cancellation, recovery and ordered log commits. The
// original SDK call/result (including image bytes) lives for this turn only.
export function installTools(
  agent: Agent,
  tools: AgentTool[],
  refreshable: string[],
  messages: Message[],
  trajectory: ChatTrajectory | undefined,
  replyText: () => string,
) {
  const hooks = watchdog(refreshable);
  // Unknown tools fail in DSH. Invalid arguments fail in Pi before beforeToolCall.
  // Count those results once per model step, separately from actual execution.
  const validated = new Set<string>();
  const rejected = new Map<string, { step: AssistantMessage; count: number }>();
  const unregister: (() => void)[] = [];
  const outcomes = new Map<string, AgentToolCallOutcome>();
  const calls = new Map<string, ToolCall>();
  let batch: AssistantMessage;
  let sequential = false;
  let terminated = 0;
  function admit(message: AssistantMessage) {
    batch = message;
    calls.clear();
    validated.clear();
    outcomes.clear();
    terminated = 0;
    sequential = false;
    for (const call of message.content)
      if (call.type === "toolCall") {
        if (!tools.length) throw new AgentError("工具已禁用，已拒绝本次调用");
        if (calls.has(call.id)) throw new AgentError("同一批工具调用编号重复");
        calls.set(
          call.id,
          call.argumentsError
            ? { ...call, argumentsError: "工具参数不是有效的 JSON" }
            : call,
        );
        if (
          tools.some(
            (tool) =>
              tool.name === call.name && tool.executionMode === "sequential",
          )
        )
          sequential = true;
      }
  }
  function checkResult() {
    if (calls.size && terminated === calls.size)
      throw new AgentError("模型仍在重复相同的工具请求，已停止本轮生成");
  }
  for (const tool of tools) {
    unregister.push(
      agent.ctx.tools.register({
        name: tool.name,
        description: tool.description,
        parameters: JSON.parse(displayJsonValue(tool.parameters)),
        host: "independent",
        isConcurrencySafe: () => !sequential,
        output: {
          schema: { type: "array", items: { type: "string" } },
          render: (_, value) =>
            (value as string[]).map((text) => ({ type: "text", text })),
        },
        async execute(_, exec) {
          const call = calls.get(exec.callId);
          if (!tools.includes(tool) || !call || call.name !== tool.name)
            throw new AgentError("工具调用与当前步骤不匹配");
          const outcome = await runToolCall(call, {
            ...hooks,
            beforeToolCall(input, signal) {
              validated.add(call.id);
              return hooks.beforeToolCall!(input, signal);
            },
            tools,
            assistantMessage: batch,
            context: { messages, tools },
            signal: exec.signal,
            onUpdate: (partialResult) =>
              trajectory?.toolProgress(call.id, partialResult),
          });
          // Pi includes the original arguments in validation diagnostics.
          // Sanitize before either the durable result or the next model step.
          if (
            outcome.isError &&
            displayJsonValue(call.arguments).includes("[已隐藏]")
          ) {
            outcome.result.content = [
              {
                type: "text",
                text: "工具调用失败，含敏感参数的错误详情已隐藏",
              },
            ];
          }
          outcomes.set(exec.callId, outcome);
          if (outcome.result.terminate) terminated++;
          const safe = (outcome.result.content ?? []).flatMap((block) =>
            block.type === "text" ? [displayToolText(block.text)] : [],
          );
          if (outcome.isError)
            throw new Error(safe.join("\n") || "工具调用失败");
          return safe;
        },
      }),
    );
  }
  agent.ctx.on(
    "session/event",
    (session, event) => {
      if (session !== agent.session) return;
      if (event.type === "tool/call") {
        const call = calls.get(event.data.callId);
        if (call) trajectory?.toolStart(call, replyText());
      }
      if (event.type !== "tool/result") return;
      const message = event.data.message;
      const call = calls.get(message.toolCallId);
      if (!call) return;
      const outcome = outcomes.get(call.id);
      const result = outcome?.result ?? {
        content: message.content.flatMap((block) =>
          block.type === "text"
            ? [{ type: "text" as const, text: block.text }]
            : [],
        ),
        details: {},
      };
      const isError = message.isError || !!outcome?.isError;
      if (isError && !validated.has(call.id)) {
        const key = callKey(call.name, call.arguments);
        const prior = rejected.get(key);
        const count =
          prior?.step === batch ? prior.count : (prior?.count ?? 0) + 1;
        rejected.set(key, { step: batch, count });
        if (count >= 3) terminated++;
      }
      trajectory?.toolEnd(call.id, result, isError, outcome?.durationMs);
      messages.push({
        role: "toolResult",
        toolCallId: call.id,
        toolName: call.name,
        content: result.content ?? [],
        details: result.details,
        usage: outcome?.result.usage,
        isError,
        durationMs: outcome?.durationMs,
        timestamp: Date.now(),
      });
    },
    { global: true },
  );
  return {
    admit,
    checkResult,
    get tools() {
      return tools;
    },
    disable() {
      tools = [];
      for (const dispose of unregister) dispose();
    },
  };
}
