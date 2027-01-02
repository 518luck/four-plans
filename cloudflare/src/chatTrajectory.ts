import { isWebTool, webReferences } from "../../shared/chatOverview";
import { displayJsonValue, displayToolText } from "./chatSessions/display";
import type { AgentTool, ToolResult } from "./agent/messages";
import {
  contentText,
  type AssistantMessageEvent,
  type AssistantMessage,
  type ToolCall,
} from "./agent/stream";
import { HttpError } from "./domain";
import type { ChatTokenCounts } from "../../shared/contracts";
import type {
  TraceFrame,
  TraceRecord,
  TraceRun,
} from "../../shared/trajectory";

// Only pass display data across the boundary. Never serialize a Pi message,
// provider options, system context or an MCP connection wholesale.
function displayJson(value: unknown) {
  const json = displayJsonValue(value);
  return limited(json ?? "");
}
function limited(text: string) {
  return text.length > 24000 ? text.slice(0, 24000) + "…（已截断）" : text;
}

function resultText(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    !("content" in value) ||
    !Array.isArray(value.content)
  )
    return "";
  return limited(
    value.content
      .flatMap((block) => {
        if (block?.type !== "text" || typeof block.text !== "string") return [];
        return [displayToolText(block.text)];
      })
      .join("\n"),
  );
}

export function createTrajectory(
  id: string,
  prompt: string,
  source: string,
  role: string,
  emit?: (event: TraceFrame) => void,
) {
  const records: TraceRecord[] = [];
  const run: TraceRun = { id, state: "running", records };
  const startedAt = Date.now();
  let seq = 0;
  let step = 0;
  let current: TraceRecord | undefined;
  let catalog: AgentTool[] = [];
  const calls = new Map<string, TraceRecord>();

  function publish(record: TraceRecord, liveResult?: string) {
    emit?.({
      type: "trajectory",
      runId: id,
      seq: ++seq,
      record: { ...record },
      liveResult,
    });
    return record;
  }

  function add(
    kind: TraceRecord["kind"],
    text: string,
    fields: Partial<TraceRecord> = {},
  ) {
    const record: TraceRecord = {
      id: id + "-" + records.length,
      kind,
      step,
      text,
      state: "complete",
      startedAt: Date.now(),
      ...fields,
    };
    records.push(record);
    return publish(record);
  }

  function addInput() {
    add("user", prompt, { id: id + "-input", source, startedAt, step: 1 });
  }

  function begin(
    model: string,
    provider: string,
    tools: AgentTool[],
    options: NonNullable<TraceRecord["options"]>,
    inputContext: NonNullable<TraceRecord["inputContext"]>,
  ) {
    const firstEvent = !records.length;
    if (!step || (catalog.length && !tools.length)) {
      add("system", step ? "工具已更新" : "初始系统提示词", {
        tools: tools.map((tool) => tool.name),
        prompt: role,
        step: step + 1,
      });
    }
    if (firstEvent) addInput();
    else if (catalog.length && !tools.length && current?.state === "failed") {
      current.error = "模型拒绝了工具调用，已停用工具重试";
      publish(current);
    }
    catalog = tools;
    calls.clear();
    step++;
    current = add("message", "", {
      state: "running",
      model,
      provider,
      options,
      inputContext,
    });
  }

  function thinking(delta: string) {
    if (!current || !delta) return;
    if (current.thinkingStartedAt === undefined) {
      current.thinkingStartedAt = Date.now();
      current.firstTokenAt ??= current.thinkingStartedAt;
      publish(current);
    }
    current.thinking = (current.thinking ?? "") + delta;
    emit?.({
      type: "trajectory",
      runId: id,
      seq: ++seq,
      id: current.id,
      thinkingDelta: delta,
    });
  }

  function stopThinking(record: TraceRecord) {
    if (
      record.thinkingStartedAt === undefined ||
      record.thinkingDurationMs !== undefined
    )
      return false;
    record.thinkingDurationMs = Math.max(
      0,
      (record.endedAt ?? Date.now()) - record.thinkingStartedAt,
    );
    return true;
  }

  function update(u: AssistantMessageEvent) {
    if (!current) return;
    if (u.type === "thinking_delta") {
      const block = u.partial.content[u.contentIndex];
      if (block?.type === "thinking" && !block.redacted) thinking(u.delta);
    }
    if (u.type === "toolcall_start") {
      current.firstTokenAt ??= Date.now();
      stopThinking(current);
      // Only the live frame needs this phase. Never stream partial arguments.
      publish({ ...current, preparingTool: true });
    } else if (
      (u.type === "thinking_end" ||
        u.type === "text_start" ||
        u.type === "text_delta" ||
        u.type === "toolcall_delta") &&
      stopThinking(current)
    ) {
      // Some providers only close the thinking block after the answer.
      // Publish before the text delta, which the client appends separately.
      publish(current);
    } else if (
      (u.type === "text_delta" || u.type === "toolcall_delta") &&
      u.delta &&
      current.firstTokenAt === undefined
    ) {
      current.firstTokenAt = Date.now();
      publish(current);
    }
    if (u.type === "text_delta") current.text += u.delta;
  }
  function finishMessage(
    { content, usage, stopReason }: AssistantMessage,
    failed: boolean,
  ) {
    if (!current) return;
    current.state =
      stopReason === "aborted" ? "interrupted" : failed ? "failed" : "complete";
    current.endedAt = Date.now();
    stopThinking(current);
    current.text = limited(contentText(content) || current.text);
    const thought = content
      .flatMap((b) =>
        b.type === "thinking" && !b.redacted ? [b.thinking] : [],
      )
      .join("\n");
    if (thought) current.thinking = thought;
    if (usage?.totalTokens) {
      const { input, output, cacheRead, cacheWrite, totalTokens, reasoning } =
        usage;
      current.usage = {
        input,
        output,
        cacheRead,
        cacheWrite,
        totalTokens,
        reasoning,
      };
    }
    if (failed)
      current.error = stopReason === "aborted" ? "已中断" : "模型请求失败";
    publish(current);
    if (!failed)
      for (const b of content) {
        if (b.type === "toolCall") calls.set(b.id, toolRecord(b));
      }
  }
  function toolRecord(call: ToolCall): TraceRecord {
    const label = toolDisplayLabel(call.name);
    return {
      id: id + "-call-" + step + "-" + calls.size,
      step,
      kind: "tool",
      text: "",
      state: "running",
      callId: call.id,
      toolName: call.name,
      ...(label && { toolLabel: label }),
      args: displayJson(call.arguments),
    };
  }
  function toolDisplayLabel(toolName: string) {
    const label = catalog.find((item) => item.name === toolName)?.label.trim();
    return label ? label.slice(0, 128) : undefined;
  }
  function toolStart(call: ToolCall, replyText: string) {
    if (!current) return;
    const { id: toolCallId, name: toolName, arguments: args } = call;
    const tool = catalog.find((item) => item.name === toolName);
    const record = calls.get(toolCallId) ?? toolRecord(call);
    const label = toolDisplayLabel(toolName);
    if (label) record.toolLabel = label;
    if (
      (toolName === "skill" ||
        toolName === "load_skill" ||
        toolName === "run_skill") &&
      typeof args?.name === "string"
    )
      record.skillName = args.name.trim().slice(0, 128);
    record.startedAt = Date.now();
    // Use the untruncated model text, trimmed like the visible reply.
    record.replyOffset = replyText.trim().length;
    if (tool)
      record.schema = displayJson({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      });
    calls.set(toolCallId, record);
    records.push(record);
    publish(record);
  }
  function toolCheck(id: string, status: NonNullable<TraceRecord["watchdog"]>) {
    const call = calls.get(id);
    if (call) call.watchdog = status;
  }
  function toolProgress(id: string, partial: ToolResult) {
    const call = calls.get(id);
    if (!call) return;
    call.text = resultText(partial);
    publish(call);
  }
  function toolEnd(
    id: string,
    result: ToolResult,
    isError: boolean,
    durationMs?: number,
    error?: { name: string; code: string },
  ) {
    const call = calls.get(id);
    if (!call) return;
    call.state = isError ? "failed" : "complete";
    call.endedAt = Date.now();
    call.durationMs = durationMs;
    if (isError && error) {
      call.errorName = error.name;
      call.errorCode = error.code;
    }
    const details = result.details;
    call.text = details?.structuredOnly
      ? displayJson(details.trajectoryResult).slice(0, 16000)
      : resultText(result);
    if (isError && !call.text)
      call.error = error ? `${error.name}: ${error.code}` : "工具调用失败";
    const live = details?.trajectoryResult;
    // Resolve actual input IDs at execution time. A tool may request the
    // latest same-name file without including its message ID in the call.
    if (!isError && call.toolName) {
      const refs = webReferences();
      if (call.toolName === "run_skill") {
        if (details?.sources?.length) call.inputs = details.sources;
        refs.link(details?.webUrl);
      } else if (isWebTool(call.toolName)) refs.collect(live);
      if (refs.links.length) call.links = refs.links;
    }
    publish(
      call,
      !isError && live !== undefined ? displayJson(live) : undefined,
    );
  }

  function auxiliary(
    kind: "compacted" | "generate_title",
    model: string,
    provider: string,
    instruction: string,
    prompt?: string,
    compaction?: TraceRecord["compaction"],
  ) {
    if (!records.length) addInput();
    const record = add(kind, "", {
      state: "running",
      model,
      provider,
      instruction,
      prompt: prompt && limited(prompt),
      compaction,
      step: kind === "generate_title" ? step + 1 : step,
    });
    function settle(
      output: string | undefined,
      usage: ChatTokenCounts | undefined,
      error?: unknown,
    ) {
      record.endedAt = Date.now();
      record.state = output
        ? "complete"
        : error instanceof HttpError && error.status === 499
          ? "interrupted"
          : "failed";
      record.text = limited(output ?? "");
      if (!output)
        record.error =
          error instanceof HttpError ? error.message : "模型请求失败";
      record.usage = usage;
      publish(record);
    }
    settle.options = (options: NonNullable<TraceRecord["options"]>) => {
      record.options = options;
    };
    return settle;
  }

  function finish(state: TraceRun["state"]) {
    run.state = state;
    for (const record of records) {
      if (record.state === "running") {
        record.state = state === "interrupted" ? "interrupted" : "failed";
        record.endedAt = Date.now();
        stopThinking(record);
        publish(record);
      }
    }
    if (
      state !== "complete" &&
      current?.state === "complete" &&
      current === records.at(-1)
    ) {
      current.state = state;
      current.error = state === "interrupted" ? "已中断" : "未完成回复";
      publish(current);
    }
    return run;
  }
  function overflow() {
    if (!current || current.error === "模型上下文已超限") return;
    current.state = "failed";
    stopThinking(current);
    current.error = "模型上下文已超限";
    publish(current);
  }
  return {
    run,
    begin,
    update,
    finishMessage,
    toolStart,
    toolCheck,
    toolProgress,
    toolEnd,
    auxiliary,
    finish,
    overflow,
  };
}
export type ChatTrajectory = ReturnType<typeof createTrajectory>;
