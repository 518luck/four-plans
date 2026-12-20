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
  preparingTool?: boolean;
  callId?: string;
  parentCallId?: string;
  toolName?: string;
  skillName?: string;
  replyOffset?: number;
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

export interface ReplyToolCall {
  id: string;
  toolName: string;
  skillName?: string;
  state: TraceState;
  replyOffset: number;
}

export function replyToolCalls(run?: TraceRun) {
  const calls: ReplyToolCall[] = [];
  for (const {
    kind,
    id,
    toolName,
    skillName,
    state,
    replyOffset,
  } of run?.records ?? []) {
    if (kind === "tool" && toolName)
      calls.push({
        id,
        toolName,
        ...(skillName && { skillName }),
        state,
        replyOffset: replyOffset ?? 0,
      });
  }
  return calls.length ? calls : undefined;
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
