import { readPreference, savePreference } from "../localPreferences";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Clock3, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AiChatMessage } from "../../../shared/contracts";
import type { TraceRun } from "../../../shared/trajectory";
import { ApiError, getChatTrajectory } from "../api";
import { type TraceStream } from "./stream";
import {
  layout,
  ledger,
  folding,
  foldTypes,
  searchable,
  matches,
  withLegacy,
  type TrajectoryCellProps,
} from "./layout";
import {
  trajectoryTimelineFocusIndexes,
  type TrajectoryTimeRange,
} from "./timeline";
import { TrajectoryTimeline } from "./TrajectoryTimeline";
import { TrajectoryTable } from "./TrajectoryTable";
import { t } from "./locales";
import css from "./views.module.css";
import bar from "./TrajectoryToolbar.module.css";

function useHistory(sessionId: string | undefined, onUnauthorized: () => void) {
  const [runs, setRuns] = useState<TraceRun[]>([]);
  const [limit, setLimit] = useState(50);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(Boolean(sessionId));
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const read = useCallback(
    async (before: string | null) => {
      if (!sessionId || request.current) return false;
      const controller = new AbortController();
      request.current = controller;
      setBusy(true);
      setError("");
      try {
        // The server pages whole turns. Fill one window even for short, tool-free chats.
        const page = await getChatTrajectory(
          sessionId,
          before,
          controller.signal,
        );
        const count = () =>
          page.runs.reduce(
            (n, r) =>
              n +
              (r.records.length
                ? r.records.filter((row) => row.kind !== "system").length
                : 2),
            0,
          );
        while (page.nextCursor && count() < 50) {
          const older = await getChatTrajectory(
            sessionId,
            page.nextCursor,
            controller.signal,
          );
          page.runs.unshift(...older.runs);
          page.nextCursor = older.nextCursor;
        }
        if (controller.signal.aborted) return false;
        setRuns((previous) =>
          before ? [...page.runs, ...previous] : page.runs,
        );
        setCursor(page.nextCursor);
        if (before) setLimit((n) => n + 50);
        return true;
      } catch (cause) {
        if (!controller.signal.aborted) {
          if (cause instanceof ApiError && cause.status === 401)
            onUnauthorized();
          else setError((cause as Error).message);
        }
        return false;
      } finally {
        if (request.current === controller) {
          request.current = null;
          setBusy(false);
        }
      }
    },
    [sessionId, onUnauthorized],
  );
  useEffect(() => {
    void read(null);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [read]);
  return {
    runs,
    limit,
    cursor,
    busy,
    error,
    read,
    expand: () => setLimit((n) => n + 50),
  };
}

const preference = "four-plans.trajectory.duration";
export default function TrajectoryView({
  target,
  sessionId,
  messages,
  stream,
  onUnauthorized,
}: {
  target?: { id: string };
  sessionId?: string;
  messages: AiChatMessage[];
  stream: TraceStream;
  onUnauthorized: () => void;
}) {
  const live = useSyncExternalStore(stream.subscribe, stream.snapshot);
  const history = useHistory(sessionId, onUnauthorized);
  const stored = useMemo(
    () => withLegacy(history.runs, messages),
    [history.runs, messages],
  );
  const { rows, turns, hasEarlier } = useMemo(
    () => layout(stored, live, history.limit),
    [stored, live, history.limit],
  );
  const [duration, setDuration] = useState(
    () => readPreference(preference) === "true",
  );
  const mode = duration ? "duration" : "sequence";
  const [range, setRange] = useState<TrajectoryTimeRange | null>(null);
  const [query, setQuery] = useState("");
  const [folded, setFolded] = useState(new Set<string>());
  const [selection, select] = useState<{ id: string; request: boolean }>();
  const [focus, setFocus] = useState<{ id: string }>();
  const selected = rows.find((row) => row.id === selection?.id);
  const { groups, byType } = useMemo(() => folding(rows), [rows]);
  const searching = !!query.trim();
  const [index, setIndex] = useState(new Map<string, string>());
  const latest = useRef(rows);
  latest.current = rows;
  const changing = live.at(-1)?.state === "running";
  useEffect(() => {
    if (!searching) {
      setIndex((current) => (current.size ? new Map() : current));
      return;
    }
    const sync = () =>
      setIndex(new Map(latest.current.map((row) => [row.id, searchable(row)])));
    sync();
    if (!changing) return;
    const timer = setInterval(sync, 3000);
    return () => clearInterval(timer);
  }, [searching, changing, stored, history.limit]);
  const hits = useMemo(() => matches(rows, query, index), [rows, query, index]);
  const visible = useMemo(
    () => ledger(rows, groups, folded, hits),
    [rows, groups, folded, hits],
  );
  const inside = useMemo(
    () => (range ? trajectoryTimelineFocusIndexes(turns, range, mode) : null),
    [range, turns, mode],
  );
  function toggle(ids: string[], collapse: boolean) {
    setFolded((current) => {
      const next = new Set(current);
      for (const id of ids)
        if (collapse) next.add(id);
        else next.delete(id);
      return next;
    });
  }
  function reveal(cell: TrajectoryCellProps) {
    if (hits && !hits.has(cell.index)) setQuery("");
    toggle(
      [...folded].filter((id) =>
        groups.get(id)?.some((item) => item.id === cell.id),
      ),
      false,
    );
    setFocus({ id: cell.id });
  }
  function choose(cell: TrajectoryCellProps, request = false, jump = false) {
    if (inside && !inside.has(cell.index)) setRange(null);
    select({ id: cell.id, request });
    if (jump) reveal(cell);
  }
  const earlier = hasEarlier || history.cursor !== null;
  async function loadOlder() {
    if (history.busy) return false;
    if (hasEarlier) {
      history.expand();
      return true;
    }
    return history.cursor ? history.read(history.cursor) : false;
  }
  const reached = useRef<typeof target>(undefined);
  const refreshed = useRef(target);
  useEffect(() => {
    if (!target || reached.current === target || history.busy || history.error)
      return;
    const cell =
      rows.find((row) => row.run === target.id && row.kind === "user") ??
      rows.find((row) => row.run === target.id);
    // A summary refreshed after switching tabs may link to a newer turn.
    // Check the latest page once before walking back through older pages.
    if (
      !cell &&
      sessionId &&
      refreshed.current !== target &&
      !stored.some((run) => run.id === target.id) &&
      !live.some((run) => run.id === target.id)
    ) {
      refreshed.current = target;
      void history.read(null);
      return;
    }
    if (!cell && earlier) {
      void loadOlder();
      return;
    }
    reached.current = target;
    if (cell) choose(cell, false, true);
  });
  return (
    <section className={css.root} aria-label="运行轨迹">
      <div className={bar.root} role="toolbar" aria-label="轨迹工具栏">
        <div className={bar.inner}>
          <div className={bar.actions}>
            <Button
              variant="ghost"
              className={bar.toggle}
              aria-pressed={duration}
              title={duration ? "使用等宽操作" : "使用实际时长"}
              onClick={() => {
                setRange(null);
                setDuration(!duration);
                savePreference(preference, String(!duration));
              }}
            >
              <Clock3 className={bar.toggleIcon} />
              时长
            </Button>
            {foldTypes.map((type) => {
              const ids = byType[type];
              const all = ids.length > 0 && ids.every((id) => folded.has(id));
              const label = (all ? "展开" : "收起") + "所有" + type;
              return (
                <Button
                  variant="ghost"
                  className={bar.action}
                  key={type}
                  aria-pressed={all}
                  aria-label={label}
                  title={label}
                  onClick={() => toggle(ids, !all)}
                >
                  <span aria-hidden className={bar.actionIcon}>
                    {all ? "⊞" : "⊟"}
                  </span>
                  {type}
                </Button>
              );
            })}
          </div>
          <label className={bar.search}>
            <Search size={11} className={bar.searchIcon} />
            <Input
              type="search"
              className={bar.searchInput}
              aria-label="搜索轨迹"
              placeholder="搜索"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
      </div>
      <TrajectoryTimeline
        key={mode}
        t={t}
        turns={turns}
        mode={mode}
        range={range}
        onRangeChange={setRange}
        searchMatchIndexes={hits}
        selectedIndex={selected?.index}
        hasEarlierRecords={earlier}
        onLoadEarlier={loadOlder}
        onRecordSelect={(i) => choose(rows[i], false, true)}
        onRecordFocus={(i) => reveal(rows[i])}
      />
      {history.error && (
        <div role="alert">
          {history.error}
          <Button
            variant="link"
            onClick={() => void history.read(history.cursor)}
          >
            重试
          </Button>
        </div>
      )}
      <div className={css.ledger}>
        <TrajectoryTable
          rows={visible}
          cells={rows}
          inside={inside}
          range={range}
          focus={focus}
          earlier={earlier}
          loading={history.busy}
          loadOlder={loadOlder}
          selected={selected}
          request={Boolean(selection?.request)}
          choose={choose}
          liveResults={stream.results}
          close={() => select(undefined)}
          clear={() => {
            select(undefined);
            setRange(null);
          }}
          toggle={(id) => toggle([id], !folded.has(id))}
          groups={groups}
        />
      </div>
    </section>
  );
}
