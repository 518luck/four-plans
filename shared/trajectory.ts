import type { ChatTokenCounts } from "./contracts";

export type TraceState = "running" | "complete" | "failed" | "interrupted";
export type TraceKind =
  | "system"
  | "user"
  | "context"
  | "message"
  | "generate_title"
  | "compacted"
  | "tool"
  | "subtool";

export interface TraceRecord {
  id: string;
  kind: TraceKind;
  step: number;
  state: TraceState;
  text: string;
  startedAt?: number;
  firstTokenAt?: number;
  endedAt?: number;
  durationMs?: number;
  model?: string;
  provider?: string;
  options?: Record<string, string | number | boolean>;
  usage?: ChatTokenCounts & { reasoning?: number };
  error?: string;
  thinking?: string;
  callId?: string;
  parentCallId?: string;
  toolName?: string;
  args?: string;
  schema?: string;
  tools?: string[];
  prompt?: string;
  instruction?: string;
  compaction?: { trigger: string; retained: number; batch: number };
  source?: string;
}

export interface TraceRun {
  turn?: number;
  id: string;
  state: TraceState;
  records: TraceRecord[];
}

export function replyThinking(run?: TraceRun) {
  return (
    run?.records
      .filter(
        (r) =>
          r.kind === "message" &&
          (r.state === "running" || r.state === "complete"),
      )
      .map((r) => r.thinking?.trim())
      .filter(Boolean)
      .join("\n\n") || undefined
  );
}

export interface TracePage {
  runs: TraceRun[];
  nextCursor: string | null;
}

export type TraceFrame = {
  type: "trajectory";
  runId: string;
  seq: number;
} & (
  | { record: TraceRecord; liveResult?: string }
  | { id: string; thinkingDelta: string }
);
