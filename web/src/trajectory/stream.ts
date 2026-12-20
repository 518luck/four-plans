import {
  replyThinking,
  replyToolCalls,
  type TraceFrame,
  type TraceRun,
  type TraceRecord,
} from "../../../shared/trajectory.ts";

// One store per open chat. The chat page itself never subscribes to token updates.
export function createTraceStream() {
  let runs: TraceRun[] = [];
  let toolCalls: ReturnType<typeof replyToolCalls>;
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
  function update(run: TraceRun, toolsChanged = true) {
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
    update({ ...run, records }, item.kind === "tool");
  }
  return {
    results,
    snapshot: () => runs,
    toolCalls: () => toolCalls,
    thinking: {
      subscribe(update: (text: string) => void) {
        let previous = "";
        const notify = () => {
          const text = replyThinking(runs.at(-1)) ?? "";
          if (text === previous) return;
          previous = text;
          update(text);
        };
        notify();
        return subscribe(notify);
      },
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
