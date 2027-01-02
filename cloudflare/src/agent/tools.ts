import type { Context } from "@deepseek-ai/cordis";
import type { ChatTrajectory } from "../chatTrajectory";
import type { Agent } from "@deepseek-ai/dsh-agent";
import { Validator } from "@cfworker/json-schema";
import { ToolArgsError } from "@deepseek-ai/dsh-tools";
import { createToolResultMessage, ToolCallId } from "@deepseek-ai/dsh-llm";
import type { AgentTool, TurnMessage, ToolResult } from "./messages.ts";
import type { AssistantMessage, ToolCall } from "./stream.ts";
import { displayJsonValue, displayToolText } from "../chatSessions/display.ts";
import { AgentError } from "./messages.ts";
import { HttpError } from "../domain.ts";
import { logger } from "../../../shared/logger.ts";
import { httpErrorFields } from "../http.ts";
import { isToolConflictResultText } from "../mcpResults.ts";
import { formatToolArgumentViolations } from "./toolArgs.ts";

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

function isWriteConflictResult(result: ToolResult): boolean {
  return result.content.some(
    (item) => item.type === "text" && isToolConflictResultText(item.text),
  );
}

export function checkToolNames(tools: AgentTool[], names = new Set<string>()) {
  for (const { name } of tools) {
    if (names.has(name))
      throw new AgentError("duplicate_tool_name", `工具名称重复：${name}`);
    names.add(name);
  }
}

function watchdog(refreshableTools: string[], trajectory?: ChatTrajectory) {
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
    beforeToolCall: (
      toolCall: ToolCall,
      assistantMessage: AssistantMessage,
    ) => {
      const key = callKey(toolCall.name, toolCall.arguments);
      const prior = attempts.get(key);
      if (
        prior &&
        (prior.batch === assistantMessage ||
          prior.count >= 2 ||
          (!prior.failed && !refreshableTools.includes(toolCall.name)))
      ) {
        // Give the model a chance to correct a repeat across turns. Stop
        // only if every call in a batch asks to terminate.
        trajectory?.toolCheck(toolCall.id, "blocked");
        const terminate = prior.warned;
        if (prior.batch !== assistantMessage) prior.warned = true;
        return {
          block: true,
          terminate,
          reason:
            "已拦截本轮重复调用。请使用已有结果，信息不足时说明缺口或调整查询条件。",
        };
      }
      trajectory?.toolCheck(toolCall.id, "passed");
      attempts.set(key, {
        batch: assistantMessage,
        count: (prior?.count ?? 0) + 1,
        failed: false,
        result: prior?.result,
      });
    },
    afterToolCall: (toolCall: ToolCall, result: ToolResult) => {
      // Invalidate matching reads only. Keep the per-turn retry ceiling and
      // the same-batch duplicate check even on a second conflict.
      const args = toolCall.arguments as Record<string, unknown>;
      if (
        toolCall.name.startsWith("mcp__") &&
        args &&
        (args.action === "publish" || !args.action) &&
        typeof args.url === "string" &&
        isWriteConflictResult(result)
      ) {
        for (const [key, previous] of attempts) {
          const [name, read] = JSON.parse(key);
          if (
            name === toolCall.name &&
            read?.action === "read" &&
            read.url === args.url
          )
            previous.failed = true;
        }
      }
      const attempt = attempts.get(callKey(toolCall.name, toolCall.arguments));
      if (!attempt) return;
      attempt.failed = !!result.isError;
      if (result.isError || !refreshableTools.includes(toolCall.name)) return;
      const text = JSON.stringify(result.content);
      if (attempt.result === text) {
        trajectory?.toolCheck(toolCall.id, "unchanged");
        return {
          content: [
            {
              type: "text" as const,
              text: "复查结果与上次完全相同，请使用上一份结果。",
            },
          ],
        };
      }
      attempt.result = text;
    },
  };
}

// DSH owns scheduling, cancellation, recovery and ordered log commits. The
// original SDK call/result (including image bytes) lives for this turn only.
export function installTools(
  ctx: Context,
  agent: Agent,
  tools: AgentTool[],
  refreshable: string[],
  messages: TurnMessage[],
  trajectory: ChatTrajectory | undefined,
  replyText: () => string,
) {
  const hooks = watchdog(refreshable, trajectory);
  // Unknown tools fail in DSH. Invalid arguments fail before execution.
  // Count those results once per model step, separately from actual execution.
  const validated = new Set<string>();
  const rejected = new Map<string, { step: AssistantMessage; count: number }>();
  const unregister: (() => void)[] = [];
  ctx.effect(() => disable);
  const outcomes = new Map<
    string,
    { result: ToolResult; durationMs: number }
  >();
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
        if (!tools.length)
          throw new AgentError("tools_disabled", "工具已禁用，已拒绝本次调用");
        if (calls.has(call.id))
          throw new AgentError(
            "duplicate_tool_call_id",
            "同一批工具调用编号重复",
          );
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
      throw new AgentError(
        "repeated_tool_call",
        "模型仍在重复相同的工具请求，已停止本轮生成",
      );
  }
  for (const tool of tools) {
    const validator = new Validator(tool.parameters, "2019-09", false);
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
            throw new AgentError(
              "tool_call_mismatch",
              "工具调用与当前步骤不匹配",
            );
          const started = Date.now();
          const args = call.arguments;
          let result: ToolResult;
          let argsError: ToolArgsError | undefined;
          const errorResult = (text: string): ToolResult => ({
            isError: true,
            content: [{ type: "text", text }],
          });
          const validation = validator.validate(args);
          if (call.argumentsError || !validation.valid) {
            const violations = call.argumentsError
              ? ["arguments must be a valid JSON object"]
              : formatToolArgumentViolations(
                  tool.parameters,
                  validation.errors,
                );
            if (!violations.length)
              violations.push("arguments do not match the tool schema");
            argsError = new ToolArgsError(violations);
            result = errorResult(argsError.message);
          } else {
            validated.add(call.id);
            const blocked = hooks.beforeToolCall(call, batch);
            if (blocked) {
              result = {
                ...errorResult(blocked.reason),
                terminate: blocked.terminate,
              };
            } else {
              try {
                exec.signal.throwIfAborted();
                result = await tool.execute(
                  call.id,
                  args,
                  exec.signal,
                  (partialResult) =>
                    trajectory?.toolProgress(call.id, partialResult),
                );
              } catch (error) {
                exec.signal.throwIfAborted();
                // User-correctable HTTP validation errors are safe tool feedback.
                // All other exceptions, including a plain Error, stay in logs.
                const validationError =
                  error instanceof HttpError &&
                  error.status >= 400 &&
                  error.status < 500 &&
                  error.cause === undefined &&
                  error.upstreamStatus === undefined;
                if (validationError) result = errorResult(error.message);
                else {
                  const inputs = Object.values(args).filter(
                    (value): value is string => typeof value === "string",
                  );
                  const sessionId = agent.session?.id;
                  logger.warn({
                    event: "chat.tool_failed",
                    tool: tool.name,
                    toolCallId: call.id,
                    ...(typeof sessionId === "string" && {
                      sessionId: String(sessionId),
                    }),
                    ...(trajectory?.run?.id && {
                      requestId: trajectory.run.id,
                    }),
                    ...httpErrorFields(error, inputs),
                  });
                  result = errorResult("工具调用失败");
                }
              }
              const update = hooks.afterToolCall(call, result);
              if (update) result.content = update.content;
            }
          }
          if (result.terminate) terminated++;
          // Validation violations contain schema paths and constraints only,
          // never argument values, so they stay visible when another field
          // needs redaction.
          if (
            !argsError &&
            result.isError &&
            displayJsonValue(args).includes("[已隐藏]")
          )
            result = errorResult("工具调用失败，含敏感参数的错误详情已隐藏");
          outcomes.set(exec.callId, {
            result,
            durationMs: Date.now() - started,
          });
          const safe = result.content.flatMap((block) =>
            block.type === "text" ? [displayToolText(block.text)] : [],
          );
          if (argsError) throw argsError;
          if (result.isError)
            throw new Error(safe.join("\n") || "工具调用失败");
          return safe;
        },
      }),
    );
  }
  ctx.on(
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
      const isError = message.isError || !!outcome?.result.isError;
      if (isError && !validated.has(call.id)) {
        const key = callKey(call.name, call.arguments);
        const prior = rejected.get(key);
        const count =
          prior?.step === batch ? prior.count : (prior?.count ?? 0) + 1;
        rejected.set(key, { step: batch, count });
        if (count >= 3) terminated++;
      }
      trajectory?.toolEnd(
        call.id,
        result,
        isError,
        outcome?.durationMs,
        event.data.error,
      );
      messages.push({
        ...createToolResultMessage({
          callId: ToolCallId(call.id),
          isError,
          content: result.content.filter((b) => b.type === "text"),
        }),
        toolName: call.name,
        images: result.content.filter((b) => b.type === "image"),
      });
    },
    { global: true },
  );
  function disable() {
    tools = [];
    for (const dispose of unregister.splice(0)) dispose();
  }
  return {
    admit,
    checkResult,
    get tools() {
      return tools;
    },
    disable,
  };
}
