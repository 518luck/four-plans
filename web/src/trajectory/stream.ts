import {
  replyThinking,
  replyToolCalls,
  type TraceFrame,
  type TraceRun,
  type TraceRecord,
} from "../../../shared/trajectory.ts";

const officeSkills = new Map([
  ["office-docx", "Word 文档"],
  ["office-pptx", "PPT 演示文稿"],
  ["office-xlsx", "Excel 表格"],
  ["office-pdf", "PDF 文档"],
]);

export function skillLabel(name: string) {
  return officeSkills.get(name) ?? name;
}

// One store per open chat. The chat page itself never subscribes to token updates.
export function createTraceStream() {
  let runs: TraceRun[] = [];
  let toolCalls: ReturnType<typeof replyToolCalls>;
  let thoughts: ReturnType<typeof replyThinking>;
  let seq = 0;
  let scheduled = false;
  const listeners = new Set<() => void>();
  const results = new Map<string, string>();
  function subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }
  function update(run: TraceRun, toolsChanged = true, thoughtsChanged = true) {
    if (thoughtsChanged) thoughts = replyThinking(run);
    if (toolsChanged) toolCalls = replyToolCalls(run);
    runs =
      runs.at(-1)?.id === run.id ? [...runs.slice(0, -1), run] : [...runs, run];
    if (listeners.size && !scheduled) {
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        for (const fn of listeners) fn();
      });
    }
  }
  function replace(run: TraceRun, item: TraceRecord) {
    const records = run.records.slice();
    const index = records.findIndex((r) => r.id === item.id);
    records[index < 0 ? records.length : index] = item;
    const prev = run.records[index];
    // Token updates go straight to the active panel. Publish the list only at step boundaries.
    const changed =
      item.kind === "message" &&
      (prev?.state !== item.state ||
        prev?.preparingTool !== item.preparingTool ||
        !!prev?.text !== !!item.text ||
        !!prev?.thinking?.trim() !== !!item.thinking?.trim());
    update({ ...run, records }, item.kind === "tool", changed);
  }
  return {
    results,
    snapshot: () => runs,
    activity() {
      const run = runs.at(-1);
      if (!run || run.state !== "running") return "";
      const active = run.records.find((item) => item.state === "running");
      switch (active?.kind) {
        case "compacted":
          return "正在压缩上下文";
        case "generate_title":
          return "正在生成标题";
        case "tool":
        case "subtool":
          if (
            active.toolName === "run_skill" ||
            active.toolName === "load_skill"
          ) {
            const action =
              active.toolName === "run_skill" ? "正在运行" : "正在读取";
            return (
              action +
              "技能" +
              (active.skillName ? " · " + skillLabel(active.skillName) : "")
            );
          }
          return active.toolName
            ? "正在执行工具 " + active.toolName
            : "正在执行工具";
        case "message":
          if (active.preparingTool) return "正在准备工具调用";
          if (active.text) return "正在生成回复";
          if (active.thinking) return "正在思考";
          return "等待模型响应";
        default:
          return run.records.at(-1)?.kind === "user" ? "正在发送" : "正在处理";
      }
    },
    toolCalls: () => toolCalls,
    failedReply(id: string) {
      const run = runs.at(-1);
      if (run?.id !== id || run.state !== "failed") return;
      // A failed turn stays local. Keep the public thinking the reader already saw.
      return { thinking: replyThinking(run, true), toolCalls };
    },
    thoughts: () => thoughts,
    thinking(id: string) {
      return {
        subscribe(update: (text: string) => void) {
          let previous = "";
          const notify = () => {
            const item = runs
              .at(-1)
              ?.records.find((record) => record.id === id);
            const text =
              item && (item.state === "running" || item.state === "complete")
                ? (item.thinking?.trim() ?? "")
                : "";
            if (text === previous) return;
            previous = text;
            update(text);
          };
          notify();
          return subscribe(notify);
        },
      };
    },
    subscribe,
    start(id: string, text: string) {
      seq = 0;
      update({
        id,
        state: "running",
        records: [
          { id: id + "-input", kind: "user", step: 1, state: "complete", text },
        ],
      });
    },
    receive(frame: TraceFrame) {
      const last = runs.at(-1);
      if (last?.id !== frame.runId) seq = 0;
      if (seq >= frame.seq) return;
      seq = frame.seq;
      const run: TraceRun =
        last?.id === frame.runId && frame.seq !== 1
          ? last
          : { id: frame.runId, state: "running", records: [] };
      if (run.state !== "running") return;
      if ("record" in frame) {
        if (frame.liveResult !== undefined) {
          results.set(frame.record.id, frame.liveResult);
          if (results.size > 1000) results.delete(results.keys().next().value!);
        }
        replace(run, frame.record);
      } else {
        const item = run.records.find((r) => r.id === frame.id);
        if (item)
          replace(run, {
            ...item,
            thinking: (item.thinking ?? "") + frame.thinkingDelta,
          });
      }
    },
    append(text: string) {
      const run = runs.at(-1);
      const item = run?.records.at(-1);
      if (run && item?.kind === "message" && item.state === "running")
        replace(run, { ...item, text: item.text + text });
    },
    finish(id: string, state: TraceRun["state"]) {
      const run = runs.at(-1);
      if (!run || run.id !== id || run.state !== "running") return;
      if (seq === 0) {
        runs = runs.slice(0, -1);
        for (const fn of listeners) fn();
        return;
      }
      update({
        ...run,
        state,
        records: run.records.map((item) =>
          item.state === "running" ||
          (state !== "complete" &&
            item === run.records.at(-1) &&
            item.kind === "message" &&
            item.state === "complete")
            ? { ...item, state }
            : item,
        ),
      });
    },
  };
}
export type TraceStream = ReturnType<typeof createTraceStream>;
