import type {
  TraceKind,
  TraceRecord,
  TraceRun,
} from "../../../shared/trajectory";
import type { AiChatMessage } from "../../../shared/contracts";

export type TrajectoryCellKind = TraceKind;
export interface AssistantMetricDetail {
  timingRecorded: boolean;
  stepStartTime?: number;
  firstTokenTime?: number;
  completedTime?: number;
}
export interface TrajectoryCellProps extends TraceRecord {
  index: number;
  turn: number;
  run: string;
  timeSeconds: number | null;
  requestOnly: boolean;
  isError: boolean;
  assistantMetrics?: AssistantMetricDetail;
  request?: number;
  legacy?: boolean;
  changes?: string;
}
export interface TrajectoryTurnModel {
  turn: number;
  groups: { cells: TrajectoryCellProps[] }[];
}

export const kinds = {
  system: "系统",
  user: "用户",
  context: "上下文",
  compacted: "扩展",
  generate_title: "扩展",
  message: "助手",
  tool: "工具",
  subtool: "子工具",
};
export function extensionName(kind: TraceKind) {
  if (kind === "compacted") return "compact_context";
  if (kind === "generate_title") return kind;
}
export const foldTypes = ["轮次", "调用", "子调用", "扩展"] as const;
export type Fold = (typeof foldTypes)[number];

export function withLegacy(runs: TraceRun[], messages: AiChatMessage[]) {
  const byId = new Map(messages.map((m, i) => [m.id, i]));
  return runs.map((run) => {
    if (run.records.length) return run;
    const index = byId.get(run.id);
    if (index === undefined) return run;
    const records: TraceRecord[] = messages
      .slice(Math.max(0, index - 1), index + 1)
      .map((m) => ({
        id: "legacy-" + m.id,
        step: 0,
        kind: m.role === "user" ? "user" : "message",
        text: m.content,
        state: "complete",
        model: m.model,
      }));
    return { ...run, records };
  });
}

export function layout(history: TraceRun[], live: TraceRun[], limit: number) {
  // A refresh can bring in later turns from another tab. Keep the server's
  // order while retaining local records and appending any unsaved turns.
  const runs = new Map(history.map((run) => [run.id, run]));
  for (const run of live) runs.set(run.id, run);
  const liveIds = new Set(live.map((run) => run.id));
  let historyEnd = history.length;
  while (historyEnd && liveIds.has(history[historyEnd - 1].id)) historyEnd--;
  let previous: TraceRecord | undefined;
  const all = [...runs.values()].map((run) => ({
    ...run,
    records: run.records.flatMap(
      (record): (TraceRecord & { changes?: string })[] => {
        if (record.kind !== "system") return [record];
        const before = previous;
        previous = record;
        if (!before) return [record];
        const changed = before.prompt !== record.prompt;
        const added =
          record.tools?.filter((name) => !before.tools?.includes(name)) ?? [];
        const removed =
          before.tools?.filter((name) => !record.tools?.includes(name)) ?? [];
        const toolsChanged = added.length || removed.length;
        const reordered =
          !toolsChanged &&
          record.tools?.some((name, i) => name !== before.tools?.[i]);
        if (!changed && !toolsChanged && !reordered) return [];
        const text = changed
          ? toolsChanged || reordered
            ? "系统提示词和工具已更新"
            : "系统提示词已更新"
          : "工具已更新";
        const changes = [
          changed && "角色指令已变更",
          reordered && "工具顺序已变更",
          added.length && "新增工具 " + added.join("、"),
          removed.length && "移除工具 " + removed.join("、"),
        ]
          .filter(Boolean)
          .join("\n");
        return [{ ...record, text, changes }];
      },
    ),
  }));
  const offset = (history[0]?.turn ?? 1) - 1;
  let skip = Math.max(
    0,
    all.slice(0, historyEnd).reduce((n, r) => n + r.records.length, 0) - limit,
  );
  const hasEarlier = skip > 0;
  const turns: TrajectoryTurnModel[] = [];
  const rows: TrajectoryCellProps[] = [];
  let request = 0;
  for (const [i, run] of all.entries()) {
    const cells: TrajectoryCellProps[] = [];
    for (const record of run.records) {
      const { kind, startedAt, endedAt, state, firstTokenAt } = record;
      const legacy = record.id.startsWith("legacy-");
      const number =
        !legacy &&
        (kind === "message" ||
          kind === "compacted" ||
          kind === "generate_title")
          ? ++request
          : undefined;
      if (skip > 0) {
        skip--;
        continue;
      }
      const duration =
        record.durationMs ??
        (startedAt !== undefined && endedAt !== undefined
          ? Math.max(0, endedAt - startedAt)
          : undefined);
      const cell: TrajectoryCellProps = {
        ...record,
        turn: offset + i + 1,
        run: run.id,
        index: rows.length,
        request: number,
        legacy,
        isError: state === "failed" || state === "interrupted",
        requestOnly:
          kind === "message" &&
          !record.text &&
          !record.thinking &&
          state !== "complete",
        timeSeconds:
          duration === undefined
            ? ["system", "user", "context"].includes(kind)
              ? 0
              : null
            : duration / 1000,
        assistantMetrics:
          kind === "message"
            ? {
                timingRecorded: startedAt !== undefined,
                stepStartTime: startedAt,
                firstTokenTime: firstTokenAt,
                completedTime: endedAt,
              }
            : undefined,
      };
      rows.push(cell);
      cells.push(cell);
    }
    if (cells.length) turns.push({ turn: offset + i + 1, groups: [{ cells }] });
  }
  return { turns, rows, hasEarlier };
}

export function preview(record: TraceRecord) {
  if (extensionName(record.kind)) {
    const title = record.kind === "generate_title";
    const result =
      record.error ||
      (record.state === "interrupted"
        ? "已中断"
        : record.state === "failed"
          ? "失败"
          : record.state === "running"
            ? "执行中…"
            : title
              ? record.text
              : "已完成");
    return (title ? "自动生成标题" : "上下文自动压缩") + " · " + result;
  }
  const text =
    record.text ||
    record.thinking ||
    record.error ||
    (record.kind === "message"
      ? "（仅工具调用）"
      : record.state === "running"
        ? "执行中…"
        : "无输出");
  const line = text
    .slice(0, 2048)
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+|\*\*|`/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > 512 || text.length > 2048
    ? line.slice(0, 512) + "…"
    : line;
}

export function searchable(cell: TrajectoryCellProps) {
  return [
    kinds[cell.kind],
    cell.kind,
    cell.kind === "message" ? "assistant" : "",
    "turn " + cell.turn,
    "第 " + cell.turn + " 轮",
    "第 " + cell.step + " 步",
    cell.text,
    cell.thinking,
    cell.error,
    cell.errorName,
    cell.errorCode,
    cell.toolName,
    cell.args,
    cell.callId,
    cell.schema,
    cell.tools?.join(" "),
    cell.model,
    cell.provider,
    extensionName(cell.kind),
    cell.instruction,
    cell.prompt,
    cell.source,
    preview(cell),
  ]
    .join("\n")
    .toLocaleLowerCase();
}

export function matches(
  rows: TrajectoryCellProps[],
  query: string,
  index: Map<string, string>,
) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  return new Set(
    rows
      .filter(
        (row) =>
          !row.requestOnly &&
          words.every((word) => index.get(row.id)?.includes(word)),
      )
      .map((row) => row.index),
  );
}

export interface LedgerRow {
  cell: TrajectoryCellProps;
  summary?: string;
  modelRow?: boolean;
  expanded?: boolean;
  fold?: string;
  boundaries: TrajectoryCellProps[];
  turnStart: boolean;
  height: number;
  key: string;
}
export function folding(rows: TrajectoryCellProps[]) {
  const groups = new Map<string, TrajectoryCellProps[]>();
  const byType: Record<Fold, string[]> = {
    轮次: [],
    调用: [],
    子调用: [],
    扩展: [],
  };
  for (const [i, cell] of rows.entries()) {
    if (cell.kind === "system" || cell.requestOnly) continue;
    const key = "turn-" + cell.run;
    const group = groups.get(key);
    if (group) {
      if (group.length === 1) byType.轮次.push(key);
      group.push(cell);
    } else groups.set(key, [cell]);
    if (extensionName(cell.kind)) {
      byType.扩展.push(cell.id);
      groups.set(cell.id, [cell]);
      continue;
    }
    const type =
      cell.kind === "message" ? "调用" : cell.kind === "tool" ? "子调用" : null;
    if (!type) continue;
    const calls: TrajectoryCellProps[] = [];
    for (let j = i + 1; j < rows.length; j++) {
      const child = rows[j];
      if (
        child.run !== cell.run ||
        child.step !== cell.step ||
        (type === "子调用" &&
          (!child.parentCallId || child.parentCallId !== cell.callId)) ||
        (child.kind !== "subtool" &&
          !(type === "调用" && child.kind === "tool"))
      )
        break;
      calls.push(child);
    }
    if (calls.length) {
      byType[type].push(cell.id);
      groups.set(cell.id, [cell, ...calls]);
    }
  }
  return { byType, groups };
}

export function ledger(
  rows: TrajectoryCellProps[],
  groups: Map<string, TrajectoryCellProps[]>,
  folded: Set<string>,
  hits: Set<number> | null,
) {
  const out: LedgerRow[] = [];
  let boundaries: TrajectoryCellProps[] = [];
  let turn = 0;
  let skipUntil = -1;
  for (const cell of rows) {
    if (hits && !hits.has(cell.index)) continue;
    if (cell.index <= skipUntil && cell.kind !== "system" && !cell.requestOnly)
      continue;
    if (cell.request) boundaries.push(cell);
    if (cell.requestOnly) continue;
    const turnStart = turn !== cell.turn && cell.kind !== "system";
    if (turnStart) turn = cell.turn;
    const row: LedgerRow = {
      cell,
      boundaries,
      turnStart,
      height: 30,
      key: cell.id,
    };
    out.push(row);
    boundaries = [];
    const key = "turn-" + cell.run;
    const isTurn = !hits && folded.has(key) && groups.get(key)?.[0] === cell;
    if (!isTurn && extensionName(cell.kind)) {
      row.expanded = !folded.has(cell.id);
      if (row.expanded)
        out.push({
          cell,
          modelRow: true,
          turnStart: false,
          boundaries: [],
          height: 30,
          key: cell.id + "-model",
        });
      continue;
    }
    if (hits) continue;
    const fold = isTurn ? key : cell.id;
    const children = groups.get(fold)?.slice(1);
    if (!children?.length || !folded.has(fold)) continue;
    skipUntil = children.at(-1)!.index;
    const tools = children.filter((c) => c.toolName);
    const names = [...new Set(tools.map((t) => t.toolName))];
    const summary = isTurn
      ? children.filter((c) => c.request).length +
        " 个步骤 · " +
        tools.length +
        " 个工具调用"
      : tools.length + " 个工具调用 · " + names.join(", ");
    out.push({
      cell,
      turnStart: false,
      key: fold + "-summary",
      fold,
      boundaries: children.filter((c) => c.request),
      height: 20,
      summary,
    });
  }
  if (boundaries.length) {
    const summary = out.at(-1);
    if (summary?.summary && summary.cell.run === boundaries[0].run)
      summary.boundaries.push(...boundaries);
    else
      out.push({
        cell: boundaries[0],
        key: boundaries[0].id,
        turnStart: false,
        height: 9,
        boundaries,
      });
  }
  return out;
}
