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

export function useChatRuns(
  onUnauthorized: () => void,
  host: UploadHost,
  enabled: boolean,
) {
  const [runs, setRuns] = useState<ChatRun[]>([]);
  const revision = useRef(0);
  const update = useCallback((run: ChatRun) => {
    revision.current++;
    setRuns((current) => [
      run,
      ...current.filter((item) => item.session.id !== run.session.id),
    ]);
  }, []);
  const forget = useCallback((id: string) => {
    revision.current++;
    setRuns((current) => current.filter((item) => item.id !== id));
  }, []);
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
    const request = ++revision.current;
    try {
      const items = await listRuns();
      if (revision.current === request) setRuns(items);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else if (!(error instanceof ApiError))
        logger.warn({ event: "chat.list_runs_failed", ...errorFields(error) });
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
      revision.current++;
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("online", sync);
    };
  }, [enabled, host, forget, update]);
  function updateSession(session: ChatRun["session"]) {
    revision.current++;
    setRuns((current) =>
      current.map((run) =>
        run.session.id === session.id ? { ...run, session } : run,
      ),
    );
  }
  function remove(id: string) {
    revision.current++;
    setRuns((current) => current.filter((run) => run.session.id !== id));
  }
  return { runs, update, updateSession, seen, remove };
}
