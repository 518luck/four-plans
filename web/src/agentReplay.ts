import type {
  TraceRecord,
  TraceRun,
  TraceState,
} from "../../shared/trajectory";
import type { LoopExample } from "./agentLoopExamples";
import type { LoopPoint } from "./agentLoopPositions";

export const traceStates: Record<TraceState, string> = {
  complete: "已完成",
  failed: "失败",
  interrupted: "已中断",
  running: "尚未结束",
};

export const guardStates = {
  passed: "通过",
  blocked: "拦截重复请求",
  unchanged: "复查结果相同",
};

export function callCategory(tool: TraceRecord) {
  if (
    tool.toolName === "skill" ||
    tool.toolName === "load_skill" ||
    tool.toolName === "run_skill"
  )
    return "skill";
  return tool.toolName?.startsWith("mcp__") ? "mcp" : "tool";
}

export function callLabel(tool: TraceRecord) {
  const name = tool.toolName;
  if (callCategory(tool) !== "skill") return name || "工具名未记录";
  let args;
  try {
    args = JSON.parse(tool.args ?? "");
  } catch {
    // Truncated display arguments are still shown verbatim in the record.
  }
  const skill = tool.skillName || (typeof args?.name === "string" && args.name);
  const path = typeof args?.path === "string" ? args.path : "";
  const target =
    skill ||
    (name === "skill" || name === "load_skill" ? "技能名未记录" : "");
  return [name, target, path].filter(Boolean).join(" · ");
}

export function inputTokens(record?: TraceRecord) {
  const usage = record?.usage;
  if (!usage) return;
  const total = usage.input + usage.cacheRead + usage.cacheWrite;
  return Number.isFinite(total) ? total : undefined;
}

export function metric(current?: number, previous?: number) {
  if (current == null) return "未记录";
  const diff = previous == null ? 0 : current - previous;
  return String(current) + (diff ? ` (${diff > 0 ? "+" : ""}${diff})` : "");
}

export function contextMetrics(input: TraceRecord, previous?: TraceRecord) {
  const current = input.inputContext;
  const prior = previous?.inputContext;
  return {
    "输入 Token": metric(inputTokens(input), inputTokens(previous)),
    历史消息: metric(current?.history, prior?.history),
    工具结果: metric(current?.toolResults, prior?.toolResults),
    收起技能页: metric(current?.foldedSkills, prior?.foldedSkills),
    系统文本长度: metric(current?.systemChars, prior?.systemChars),
  };
}

type ReplayFrame = LoopExample["frames"][number] & {
  records: TraceRecord[];
  input?: TraceRecord;
  previous?: TraceRecord;
  system?: TraceRecord;
  priorSystem?: TraceRecord;
  results?: TraceRecord[];
};

type Jump = {
  node: ReplayFrame["node"];
  category: LoopPoint["category"];
  label: string;
  index: number;
};

export function buildReplay(run: TraceRun, answer?: string) {
  const frames: ReplayFrame[] = [];
  const jumps: Jump[] = [];
  const records = run.records;
  const user = records.find((r) => r.kind === "user");
  const question = user?.text || "提问未记录";
  const source =
    user?.source === "用户" ? "用户提问" : user?.source || "本轮输入";
  let pending: TraceRecord[] = [];
  let results: TraceRecord[] = [];
  let system: TraceRecord | undefined;
  let priorSystem: TraceRecord | undefined;
  let previous: TraceRecord | undefined;
  let requestCount = 0;
  const addJump = (
    node: Jump["node"],
    category: Jump["category"],
    label: string,
  ) => {
    if (!jumps.some((j) => j.node === node && j.category === category))
      jumps.push({ node, category, label, index: frames.length });
  };

  // A context frame describes an observed request. Earlier traces have no
  // input counts. Never reconstruct what fit by appending all previous text.
  function context(input?: TraceRecord) {
    if (!input && !pending.length) return;
    if (pending.some((r) => r.kind === "system" && r.tools))
      addJump("context", "tool", "工具目录");
    const lines = input
      ? Object.entries(contextMetrics(input, previous)).map(
          ([key, value]) => key + "  " + value,
        )
      : [];
    const events = pending.map((r) =>
      r.kind === "user"
        ? source
        : r.kind === "system"
          ? r.tools
            ? `工具声明 ${r.tools.length} 项`
            : "角色记录"
          : "上下文记录",
    );
    if (results.length)
      events.push("上次请求后记录了 " + results.map(callLabel).join("、"));
    frames.push({
      node: "context",
      title: input ? `第 ${requestCount} 次请求的上下文` : "本轮输入记录",
      detail: events.join(" · ") || "查看本次请求记录的输入用量和上下文统计。",
      sample:
        lines.join("\n") ||
        pending.map((r) => r.text).join("\n") ||
        "内容未记录",
      records: pending,
      input,
      previous,
      system,
      priorSystem,
      results,
    });
    pending = [];
    priorSystem = system;
    if (input) {
      previous = input;
      results = [];
    }
  }

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.kind === "system" || r.kind === "user" || r.kind === "context") {
      if (r.kind === "system") system = r;
      pending.push(r);
      continue;
    }
    if (r.kind === "message") {
      requestCount++;
      context(r);
      frames.push({
        node: "model",
        title: `第 ${requestCount} 次模型请求`,
        detail: [r.provider, r.model || "模型未记录", traceStates[r.state]]
          .filter(Boolean)
          .join(" · "),
        sample:
          [r.error, r.text].filter(Boolean).join("\n") ||
          "这次请求未记录正文。",
        records: [r],
      });
      continue;
    }
    context();
    if (r.kind === "compacted" || r.kind === "generate_title") {
      const title = r.kind === "generate_title";
      const node = title ? "answer" : "context";
      const label = title ? "自动标题" : "上下文压缩";
      addJump(node, "extension", label);
      frames.push({
        node,
        title: label + " · " + traceStates[r.state],
        detail: [
          r.model || "模型未记录",
          r.compaction?.trigger,
          r.compaction &&
            `本批 ${r.compaction.batch} 项，保留 ${r.compaction.retained} 条原文`,
        ]
          .filter(Boolean)
          .join(" · "),
        sample:
          [r.error, r.text].filter(Boolean).join("\n") || "扩展输出未记录",
        records: [r],
      });
      continue;
    }
    // The collector stores one final record per call. Show all arguments
    // together, then their paired results, without inventing completion order.
    const batch = [r];
    while (i + 1 < records.length) {
      const next = records[i + 1];
      if (
        (next.kind !== "tool" && next.kind !== "subtool") ||
        next.step !== r.step
      )
        break;
      batch.push(next);
      i++;
    }
    for (const tool of batch) {
      const category = callCategory(tool);
      addJump(
        "tools",
        category,
        { tool: "工具请求", skill: "Skill 调用", mcp: "MCP 调用" }[category],
      );
    }
    if (batch.some((t) => t.watchdog))
      addJump("tools", "extension", "重复检查");
    frames.push({
      node: "tools",
      title: `工具请求 · ${batch.length} 项`,
      detail: batch
        .map(
          (t) =>
            callLabel(t) +
            (t.watchdog
              ? " · 重复检查" + (t.watchdog === "blocked" ? "已拦截" : "通过")
              : ""),
        )
        .join("、"),
      sample: batch
        .map((t) => [t.toolName, t.args ?? "参数未记录"].join(" "))
        .join("\n\n"),
      records: batch,
    });
    for (const t of batch) {
      const category = callCategory(t);
      addJump(
        "result",
        category,
        { tool: "工具结果", skill: "Skill 返回", mcp: "MCP 返回" }[category],
      );
    }
    frames.push({
      node: "result",
      title: "工具结果",
      detail: batch
        .map((t) => callLabel(t) + " · " + traceStates[t.state])
        .join("、"),
      sample: batch
        .map((t) =>
          [
            batch.length > 1 ? t.toolName : "",
            t.error,
            t.text || (!t.error && "结果未记录"),
          ]
            .filter(Boolean)
            .join("\n"),
        )
        .join("\n\n"),
      records: batch,
    });
    results.push(...batch);
  }
  context();
  const complete = run.state === "complete";
  frames.push({
    node: "answer",
    title: complete ? "本轮已完成" : "本轮" + traceStates[run.state],
    detail: complete
      ? answer != null
        ? "按本轮回复 ID 关联的正式消息。"
        : "未取得对应的正式回复。"
      : "仅展示保存下来的轨迹。",
    sample: complete
      ? (answer ?? "请在模型请求步骤查看已记录的输出。")
      : records.at(-1)?.error || "结束原因未记录",
    records: [],
  });
  return {
    run,
    question,
    source,
    frames,
    jumps,
    direct: !frames.some((f) => f.node === "tools"),
  };
}

export type Replay = ReturnType<typeof buildReplay>;
