import {
  useState,
  useEffect,
  useEffectEvent,
  useRef,
  useCallback,
} from "react";
import { ApiError } from "./api";
import { listRuns, markSeen } from "./chatRuns";
import type { ChatRun } from "../../shared/chatRuns";

export function useChatRuns(onUnauthorized: () => void) {
  const [runs, setRuns] = useState<ChatRun[]>([]);
  const revision = useRef(0);
  const update = useCallback((run: ChatRun) => {
    revision.current++;
    setRuns((current) => [
      run,
      ...current.filter((item) => item.session.id !== run.session.id),
    ]);
  }, []);
  const seen = useCallback(async (id: string) => {
    try {
      await markSeen(id);
      revision.current++;
      setRuns((current) => current.filter((item) => item.id !== id));
    } catch {
      /* A later refresh can retry the read receipt. */
    }
  }, []);
  const refresh = useEffectEvent(async () => {
    const request = ++revision.current;
    try {
      const items = await listRuns();
      if (revision.current === request) setRuns(items);
      return items.some((item) => item.state === "running");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      return true;
    }
  });
  const active = runs.some((run) => run.state === "running");
  useEffect(() => {
    let timer: number;
    let closed = false;
    async function poll() {
      clearTimeout(timer);
      if (document.hidden) return;
      const running = await refresh();
      if (!closed) {
        clearTimeout(timer);
        timer = window.setTimeout(poll, running ? 3000 : 15000);
      }
    }
    void poll();
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("online", poll);
    return () => {
      closed = true;
      revision.current++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("online", poll);
    };
  }, [active]);
  function remove(id: string) {
    revision.current++;
    setRuns((current) => current.filter((run) => run.session.id !== id));
  }
  return { runs, update, seen, remove };
}
