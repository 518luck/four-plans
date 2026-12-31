import { errorFields, logger } from "../../shared/logger.ts";
import {
  useState,
  useEffect,
  useEffectEvent,
  useRef,
  useCallback,
} from "react";
import { watchClient, watchRuns } from "./chatPlugins/observe";
import type { UploadHost } from "./chatDock/upload";
import { ApiError } from "./api";
import { listRuns, markSeen } from "./chatRuns";
import type { ChatRun } from "../../shared/chatRuns";

type RunChange = (runs: ChatRun[]) => ChatRun[];

export function useChatRuns(
  onUnauthorized: () => void,
  host: UploadHost,
  enabled: boolean,
) {
  const [runs, setRuns] = useState<ChatRun[]>([]);
  // Replay changes received during a refresh without losing other unread runs.
  const pending = useRef<RunChange[] | null>(null);
  const change = useCallback((apply: RunChange) => {
    pending.current?.push(apply);
    setRuns(apply);
  }, []);
  const update = useCallback(
    (run: ChatRun) =>
      change((current) => [
        run,
        ...current.filter((item) => item.session.id !== run.session.id),
      ]),
    [change],
  );
  const forget = useCallback(
    (id: string) =>
      change((current) => current.filter((item) => item.id !== id)),
    [change],
  );
  const seen = useCallback(
    async (id: string) => {
      try {
        await markSeen(id);
        forget(id);
      } catch (error) {
        // API failures are reported by request. A later refresh can retry the receipt.
        if (!(error instanceof ApiError))
          logger.warn({
            event: "chat.mark_seen_failed",
            ...errorFields(error),
          });
      }
    },
    [forget],
  );
  const refresh = useEffectEvent(async () => {
    const changes: RunChange[] = [];
    pending.current = changes;
    try {
      const items = await listRuns();
      if (pending.current === changes)
        setRuns(changes.reduce((runs, apply) => apply(runs), items));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else if (!(error instanceof ApiError))
        logger.warn({ event: "chat.list_runs_failed", ...errorFields(error) });
    } finally {
      if (pending.current === changes) pending.current = null;
    }
  });
  useEffect(() => {
    if (!enabled) return;
    const sync = () => {
      if (!document.hidden) void refresh();
    };
    sync();
    const stop = watchClient(host, (ctx) =>
      watchRuns(ctx, sync, (notice) => {
        if (notice.type === "seen") forget(notice.id);
        else if (!notice.side) update(notice.next ?? notice.job);
      }),
    );
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("online", sync);
    return () => {
      stop();
      pending.current = null;
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("online", sync);
    };
  }, [enabled, host, forget, update]);
  function remove(id: string) {
    change((current) => current.filter((run) => run.session.id !== id));
  }
  return { runs, update, seen, remove };
}
