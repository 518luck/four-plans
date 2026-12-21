import { isWebTool, webReferences } from "../../shared/chatOverview";
import { displayJsonValue, displayToolText } from "./chatSessions/display";
import type { AgentEvent, AgentTool } from "@earendil-works/pi-agent-core";
import { contentText } from "@earendil-works/pi-ai";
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
    });
  }

  function thinking(delta: string) {
    if (!current || !delta) return;
    current.firstTokenAt ??= Date.now();
    if (!current.thinking) publish(current);
    current.thinking = (current.thinking ?? "") + delta;
    emit?.({
      type: "trajectory",
      runId: id,
      seq: ++seq,
      id: current.id,
      thinkingDelta: delta,
    });
  }

  function receive(event: AgentEvent, replyText: string) {
    if (!current) return;
    if (event.type === "message_update") {
      const u = event.assistantMessageEvent;
      if (u.type === "thinking_delta") {
        const block = u.partial.content[u.contentIndex];
        if (block?.type === "thinking" && !block.redacted) thinking(u.delta);
      }
      if (u.type === "toolcall_start") {
        current.firstTokenAt ??= Date.now();
        // Only the live frame needs this phase. Never stream partial arguments.
        publish({ ...current, preparingTool: true });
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
    if (event.type === "message_end" && event.message.role === "assistant") {
      const { content, usage, stopReason } = event.message;
      const failed = stopReason === "error" || stopReason === "aborted";
      current.state =
        stopReason === "aborted"
          ? "interrupted"
          : failed
            ? "failed"
            : "complete";
      current.endedAt = Date.now();
      current.text = limited(contentText(content, "") || current.text);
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
          if (b.type === "toolCall")
            calls.set(b.id, {
              id: id + "-call-" + step + "-" + calls.size,
              step,
              kind: "tool",
              text: "",
              state: "running",
              callId: b.id,
              toolName: b.name,
              args: displayJson(b.arguments),
            });
        }
    }
    if (event.type === "tool_execution_start") {
      const { toolCallId, toolName, args } = event;
      const tool = catalog.find((item) => item.name === toolName);
      const record = calls.get(toolCallId) ?? {
        id: id + "-call-" + step + "-" + calls.size,
        step,
        kind: "tool",
        text: "",
        state: "running",
        callId: toolCallId,
        toolName,
        args: displayJson(args),
      };
      if (
        (toolName === "load_skill" || toolName === "run_skill") &&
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
    if (
      event.type === "tool_execution_update" ||
      event.type === "tool_execution_end"
    ) {
      const call = calls.get(event.toolCallId);
      if (!call) return;
      if (event.type === "tool_execution_update") {
        call.text = resultText(event.partialResult);
        publish(call);
        return;
      }
      call.state = event.isError ? "failed" : "complete";
      call.endedAt = Date.now();
      call.durationMs = event.durationMs;
      const details = event.result?.details;
      call.text = details?.structuredOnly
        ? displayJson(details.trajectoryResult).slice(0, 16000)
        : resultText(event.result);
      if (event.isError && !call.text) call.error = "工具调用失败";
      const live = details?.trajectoryResult;
      // Resolve actual input IDs at execution time. A tool may request the
      // latest same-name file without including its message ID in the call.
      if (!event.isError && call.toolName) {
        const refs = webReferences();
        if (call.toolName === "run_skill") {
          if (details?.sources?.length) call.inputs = details.sources;
          refs.link(details?.webUrl);
        } else if (isWebTool(call.toolName)) refs.collect(live);
        if (refs.links.length) call.links = refs.links;
      }
      publish(
        call,
        !event.isError && live !== undefined ? displayJson(live) : undefined,
      );
    }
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
    current.error = "模型上下文已超限";
    publish(current);
  }
  function nativeReply(text: string, usage?: ChatTokenCounts) {
    if (!current) return;
    current.text = limited(text);
    current.state = "complete";
    current.endedAt = Date.now();
    current.usage = usage;
    publish(current);
  }
  return {
    run,
    begin,
    receive,
    thinking,
    auxiliary,
    finish,
    overflow,
    nativeReply,
  };
}
export type ChatTrajectory = ReturnType<typeof createTrajectory>;
