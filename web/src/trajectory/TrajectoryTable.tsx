import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Kind } from "./Kind";
import { Spinner } from "@/components/ui/spinner";
import {
  kinds,
  preview,
  type LedgerRow,
  type TrajectoryCellProps as Cell,
} from "./layout";
import type { TrajectoryTimeRange } from "./timeline";
import { Inspector } from "./Inspector";
import css from "./TrajectoryTable.module.css";

function Content({ row }: { row: LedgerRow }) {
  const { cell, summary } = row;
  if (summary)
    return (
      <span className={css.collapsedTurnContent} title={summary}>
        <span className={css.collapsedTurnEllipsis}>…</span>
        <span className={css.collapsedTurnText}>{summary}</span>
      </span>
    );
  if (row.modelRow) {
    const details = [
      "模型",
      cell.model,
      cell.timeSeconds !== null && Math.round(cell.timeSeconds * 1000) + " ms",
      cell.usage && cell.usage.totalTokens + " tok",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <span className={css.contentText} title={details}>
        └　{details}
      </span>
    );
  }
  const text = preview(cell);
  if (!cell.toolName)
    return (
      <span className={css.contentText} title={text}>
        {cell.legacy && cell.kind === "message" && (
          <span className={css.legacy}>此轮未记录执行轨迹 · </span>
        )}
        <span
          className={text === "（仅工具调用）" ? css.toolCallOnly : undefined}
        >
          {text}
        </span>
      </span>
    );
  return (
    <span
      className={css.resultPreview}
      title={cell.toolName + " " + cell.args + " → " + text}
    >
      <span className={css.resultRequest}>
        <span className={css.toolCallNameTypeface}>{cell.toolName}</span>
        <span className={css.toolCallPayload}>{cell.args}</span>
      </span>
      <span
        className={css.inlineResult + " " + (cell.isError ? css.error : "")}
      >
        <span className={css.arrow}>→</span>
        <span className={css.inlineResultText}>{text}</span>
      </span>
    </span>
  );
}

interface TableProps {
  rows: LedgerRow[];
  cells: Cell[];
  inside: Set<number> | ReadonlySet<number> | null;
  range: TrajectoryTimeRange | null;
  focus?: { id: string };
  earlier: boolean;
  loading: boolean;
  loadOlder: () => Promise<boolean>;
  selected?: Cell;
  request: boolean;
  choose: (cell: Cell, request?: boolean, jump?: boolean) => void;
  close: () => void;
  clear: () => void;
  toggle: (id: string) => void;
  groups: Map<string, Cell[]>;
  liveResults: Map<string, string>;
}

export function TrajectoryTable({
  rows,
  cells,
  inside,
  range,
  focus,
  earlier,
  loading,
  loadOlder,
  selected,
  request,
  choose,
  close,
  clear,
  toggle,
  groups,
  liveResults,
}: TableProps) {
  const pane = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();
  const follow = useRef(true);
  const virtual = earlier || rows.length > 100;
  // Keep the first visible row stationary even when the final prepend disables virtualization.
  const anchor = useRef<{ key: string; offset: number }>(null);
  function remember(el: HTMLDivElement) {
    if (!earlier || follow.current) {
      anchor.current = null;
      return;
    }
    let top = 30;
    for (const row of rows) {
      if (top + row.height > el.scrollTop) {
        anchor.current = { key: row.key, offset: el.scrollTop - top };
        break;
      }
      top += row.height;
    }
  }
  const first = rows[0]?.key;
  useLayoutEffect(() => {
    const el = pane.current;
    const saved = anchor.current;
    if (!el || !saved || follow.current) return;
    let top = earlier ? 30 : 0;
    for (const row of rows) {
      if (row.key === saved.key) {
        el.scrollTop = top + saved.offset;
        break;
      }
      top += row.height;
    }
    anchor.current = null;
  }, [first, earlier]);
  const list = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
    count: rows.length,
    enabled: virtual,
    getScrollElement: () => pane.current,
    estimateSize: (i) => rows[i].height,
    getItemKey: (i) => rows[i].key,
    overscan: 12,
    anchorTo: "end",
    scrollMargin: earlier ? 30 : 0,
    scrollEndThreshold: 2,
  });
  const items = list.getVirtualItems();
  const start = items[0]?.index ?? 0;
  const end = (items.at(-1)?.index ?? -1) + 1;
  const shown = virtual ? rows.slice(start, end) : rows;
  const padTop = (items[0]?.start ?? 0) - (earlier ? 30 : 0);
  const padBottom =
    list.getTotalSize() - (items.at(-1)?.end ?? 0) + (earlier ? 30 : 0);
  const last = rows.at(-1)?.key;
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el || !follow.current || loading) return;
    el.scrollTop = el.scrollHeight;
  }, [last, loading, virtual]);
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el) return;
    const measure = () => {
      if (follow.current) el.scrollTop = el.scrollHeight;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const previous = useRef<{
    range: TableProps["range"];
    focus: TableProps["focus"];
  }>({ range: null, focus: undefined });
  useLayoutEffect(() => {
    const changed = previous.current.focus !== focus;
    if (!changed && previous.current.range === range) return;
    previous.current = { range, focus };
    const indexes = rows.flatMap((r, i) =>
      !r.summary &&
      (changed ? r.cell.id === focus?.id : inside?.has(r.cell.index))
        ? [i]
        : [],
    );
    if (!indexes.length || !pane.current) return;
    follow.current = false;
    const tall =
      (indexes.at(-1)! - indexes[0] + 1) * 30 > pane.current.clientHeight;
    const index = indexes[tall ? 0 : Math.floor((indexes.length - 1) / 2)];
    const align = tall ? "start" : "center";
    if (virtual) list.scrollToIndex(index, { align });
    else
      pane.current.querySelectorAll("tr")[index]?.scrollIntoView({
        block: align,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }, [range, focus, inside, rows, list, virtual]);
  function spacer(height: number) {
    return height > 0 ? (
      <tr
        aria-hidden
        data-virtual-spacer
        className={css.virtualSpacer}
        style={
          {
            "--trajectory-virtual-spacer-height": height + "px",
          } as CSSProperties
        }
      >
        <td colSpan={2} />
      </tr>
    ) : null;
  }
  return (
    <div className={css.split}>
      <div
        ref={pane}
        className={css.tablePane}
        onClick={(e) => {
          if (e.target === e.currentTarget) clear();
        }}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current =
            el.scrollHeight - el.scrollTop - el.clientHeight <= 2;
          remember(el);
          if (el.scrollTop <= 48 && earlier && !loading && !follow.current)
            void loadOlder();
        }}
      >
        {loading && !rows.length ? (
          <div role="status" className={css.historyLoadingBar}>
            <Spinner />
            正在加载轨迹…
          </div>
        ) : (
          <>
            {earlier && (
              <button
                className={css.historyLoadButton}
                disabled={loading}
                onClick={() => void loadOlder()}
              >
                {loading ? "正在加载更早的历史…" : "加载更早的历史"}
              </button>
            )}
            <table
              className={css.table}
              aria-label="轨迹记录"
              aria-rowcount={rows.length}
            >
              <colgroup>
                <col className={css.eventColumn} />
                <col className={css.contentColumn} />
              </colgroup>
              <tbody>
                {virtual && spacer(padTop)}
                {shown.map((row, offset) => {
                  const { cell, key, turnStart, summary, fold, boundaries } =
                    row;
                  const active =
                    !summary &&
                    request === Boolean(row.modelRow) &&
                    selected?.id === cell.id;
                  const label = row.modelRow
                    ? "模型调用 " + cell.model
                    : cell.requestOnly
                      ? "请求 #" + cell.request
                      : (summary ??
                        kinds[cell.kind] +
                          " " +
                          (cell.toolName ?? "") +
                          " " +
                          preview(cell));
                  const activate = () =>
                    fold
                      ? toggle(fold)
                      : !cell.requestOnly &&
                        choose(cell, Boolean(row.modelRow));
                  const turnKey = "turn-" + cell.run;
                  return (
                    <tr
                      key={key}
                      tabIndex={cell.requestOnly ? -1 : 0}
                      aria-label={label}
                      aria-rowindex={start + offset + 1}
                      aria-selected={active}
                      data-turn-end={
                        rows[start + offset + 1]?.cell.turn !== cell.turn
                      }
                      data-kind={row.modelRow ? "extension-model" : cell.kind}
                      data-turn-start={turnStart}
                      data-selected={active}
                      data-error={cell.isError}
                      data-collapsed-summary={
                        summary
                          ? fold === turnKey
                            ? "turn"
                            : cell.kind === "message"
                              ? "assistant"
                              : "tool"
                          : undefined
                      }
                      data-timeline-focus={
                        inside && !summary
                          ? inside.has(cell.index)
                            ? "inside"
                            : "outside"
                          : undefined
                      }
                      data-request-only={cell.requestOnly}
                      data-terminal-request-boundary={cell.requestOnly}
                      onClick={activate}
                      onKeyDown={(e) => {
                        if (
                          e.currentTarget === e.target &&
                          (e.key === "Enter" || e.key === " ")
                        ) {
                          e.preventDefault();
                          activate();
                        }
                      }}
                      onDoubleClick={() => {
                        if (summary) return;
                        if (groups.has(cell.id)) toggle(cell.id);
                        else if (turnStart && groups.has(turnKey))
                          toggle(turnKey);
                      }}
                    >
                      <td className={css.event}>
                        {boundaries.map((b, i) => (
                          <button
                            key={b.id}
                            type="button"
                            className={
                              css.requestBoundaryControl +
                              " " +
                              (request && b.id === selected?.id
                                ? css.requestBoundaryControlActive
                                : "")
                            }
                            style={
                              {
                                "--request-boundary-offset": i * 8 + "px",
                              } as CSSProperties
                            }
                            aria-label={"请求 #" + b.request}
                            data-label={"请求 #" + b.request}
                            data-request-status={b.isError ? "error" : b.state}
                            onClick={(e) => {
                              e.stopPropagation();
                              choose(b, true);
                            }}
                            onDoubleClick={(e) => e.stopPropagation()}
                          />
                        ))}
                        {cell.turn === selected?.turn && (
                          <span className={css.turnRail} />
                        )}
                        {active && <span className={css.selectionRail} />}
                        {turnStart && (
                          <span className={css.turnLabel}>
                            <span className={css.turnLabelFull}>
                              第 {cell.turn} 轮
                            </span>
                            <span className={css.turnLabelCompact}>
                              #{cell.turn}
                            </span>
                          </span>
                        )}
                        {!summary && !cell.requestOnly && !row.modelRow && (
                          <div className={css.eventInner}>
                            <span className={css.kindSlot}>
                              <Kind cell={cell} />
                            </span>
                          </div>
                        )}
                      </td>
                      <td className={css.content}>
                        {row.expanded !== undefined ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-expanded={row.expanded}
                              aria-label={
                                (row.expanded ? "收起" : "展开") +
                                (cell.kind === "generate_title"
                                  ? "自动生成标题"
                                  : "上下文自动压缩")
                              }
                              className="flex size-6 shrink-0 items-center justify-center"
                              onDoubleClick={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggle(cell.id);
                              }}
                            >
                              {row.expanded ? (
                                <ChevronDown size={14} />
                              ) : (
                                <ChevronRight size={14} />
                              )}
                            </button>
                            <Content row={row} />
                          </div>
                        ) : (
                          !cell.requestOnly && <Content row={row} />
                        )}
                      </td>
                    </tr>
                  );
                })}
                {virtual && spacer(padBottom)}
              </tbody>
            </table>
          </>
        )}
      </div>
      {selected && (
        <Inspector
          cell={selected}
          cells={cells}
          request={request}
          choose={choose}
          close={close}
          width={width}
          setWidth={setWidth}
          live={liveResults.get(selected.id)}
        />
      )}
    </div>
  );
}
