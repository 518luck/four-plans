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
  inputContext?: {
    history: number;
    toolResults: number;
    systemChars: number;
    foldedSkills: number;
  };
  usage?: ChatTokenCounts & { reasoning?: number };
  error?: string;
  errorName?: string;
  errorCode?: string;
  thinking?: string;
  thinkingStartedAt?: number;
  thinkingDurationMs?: number;
  preparingTool?: boolean;
  callId?: string;
  parentCallId?: string;
  toolName?: string;
  skillName?: string;
  watchdog?: "passed" | "blocked" | "unchanged";
  replyOffset?: number;
  args?: string;
  schema?: string;
  tools?: string[];
  prompt?: string;
  instruction?: string;
  compaction?: { trigger: string; retained: number; batch: number };
  source?: string;
  inputs?: { name: string; messageId: string }[];
  links?: { url: string; title?: string }[];
  created?: { plan?: string; tag?: string };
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

export function replyToolCalls(run?: Pick<TraceRun, "records">) {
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

export interface ReplyThought {
  id: string;
  text: string;
  // Several tools and thoughts can share a single position in the reply text.
  afterTools: number;
  active?: true;
  startedAt?: number;
  durationMs?: number;
}

export function replyThinking(
  run?: Pick<TraceRun, "records">,
  includeFailed = false,
) {
  const thoughts: ReplyThought[] = [];
  let afterTools = 0;
  for (const record of run?.records ?? []) {
    if (record.kind === "tool" && record.toolName) afterTools++;
    if (record.kind !== "message") continue;
    const { state, id } = record;
    if (!includeFailed && state !== "running" && state !== "complete") continue;
    const text = record.thinking?.trim();
    if (!text) continue;
    const { thinkingStartedAt, thinkingDurationMs } = record;
    const active =
      state === "running" &&
      thinkingDurationMs == null &&
      !record.text &&
      !record.preparingTool;
    thoughts.push({
      id,
      text,
      afterTools,
      ...(active && { active: true as const }),
      ...(active &&
        thinkingStartedAt != null && { startedAt: thinkingStartedAt }),
      ...(thinkingDurationMs != null && { durationMs: thinkingDurationMs }),
    });
  }
  return thoughts.length ? thoughts : undefined;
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
