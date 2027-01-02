import type { ChatTokenCounts } from "./contracts";
import { toolCallSummary } from "./toolCallSummary";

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
  /** Display name of the tool at call time, from the advertised tool catalog. */
  toolLabel?: string;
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
  /** Display name recorded with the call; falls back to static labels when absent. */
  label?: string;
  skillName?: string;
  /** One-line summary derived from the call arguments. */
  summary?: string;
  /** Command output and truncation notice shown with a run_skill step. */
  output?: string;
  /** Full run_skill argv commands shown in the terminal card. */
  commands?: string[][];
  state: TraceState;
  replyOffset: number;
}

function runSkillCommands(args: string | undefined) {
  if (!args) return undefined;
  try {
    const parsed = JSON.parse(args) as { commands?: unknown };
    if (!Array.isArray(parsed.commands)) return undefined;
    const commands = parsed.commands
      .filter((command): command is unknown[] => Array.isArray(command))
      .map((command) =>
        command.filter((part): part is string => typeof part === "string"),
      )
      .filter((command) => command.length > 0);
    return commands.length ? commands : undefined;
  } catch {
    return undefined;
  }
}

export function replyToolCalls(run?: Pick<TraceRun, "records">) {
  const calls: ReplyToolCall[] = [];
  for (const {
    kind,
    id,
    toolName,
    toolLabel,
    skillName,
    state,
    replyOffset,
    args,
    text,
  } of run?.records ?? []) {
    if (kind === "tool" && toolName) {
      const summary = toolCallSummary(toolName, args);
      const output =
        toolName === "run_skill" && typeof text === "string" && text.trim()
          ? text.trim()
          : undefined;
      const commands =
        toolName === "run_skill" ? runSkillCommands(args) : undefined;
      calls.push({
        id,
        toolName,
        ...(toolLabel && { label: toolLabel }),
        ...(skillName && { skillName }),
        ...(summary && { summary }),
        ...(output && { output }),
        ...(commands && { commands }),
        state,
        replyOffset: replyOffset ?? 0,
      });
    }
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
