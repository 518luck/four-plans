import { useEffect, useRef, useState, type SetStateAction } from "react";
import { ApiError, request } from "./api";

// Focus and visibilitychange usually arrive together when a tab returns.
export function watchWorkspaceRefresh(load: () => Promise<unknown>) {
  let pending = false;
  async function refresh() {
    if (pending) return;
    pending = true;
    try {
      await load();
    } finally {
      pending = false;
    }
  }
  const visible = () => {
    if (document.visibilityState === "visible") void refresh();
  };
  void refresh();
  const timer = window.setInterval(visible, 30_000);
  window.addEventListener("focus", visible);
  document.addEventListener("visibilitychange", visible);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", visible);
    document.removeEventListener("visibilitychange", visible);
  };
}

// 博客标签与飞书设置独立刷新，保留编辑中的本地草稿。
export function useWorkspaceResource<T>(
  active: boolean,
  path: string,
  onUnauthorized: () => void,
) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const reading = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!active) return;
    setLoading(true);
    const stop = watchWorkspaceRefresh(async () => {
      const controller = new AbortController();
      reading.current = controller;
      const { signal } = controller;
      try {
        const result = await request<T>(path, { signal });
        if (!signal.aborted) setData(result);
      } catch (error) {
        if (
          !signal.aborted &&
          error instanceof ApiError &&
          error.status === 401
        )
          onUnauthorized();
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    });
    return () => {
      stop();
      reading.current?.abort();
    };
  }, [active, path, onUnauthorized, attempt]);
  function saved(value: SetStateAction<T | undefined>) {
    reading.current?.abort();
    setData(value);
    setLoading(false);
  }
  return { data, loading, saved, retry: () => setAttempt((n) => n + 1) };
}
