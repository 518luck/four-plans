import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import { ApiError, jsonBody, request } from "./api";
import { readPreference, savePreference } from "./localPreferences";

const path = "/api/settings/workspace-chat";

export function useWorkspaceChatPreference(
  username: string,
  onUnauthorized: () => void,
) {
  const key = "four-plans-workspace-chat-collapsed-" + username;
  const [collapsed, setCollapsed] = useState<boolean | null>(null);
  const reading = useRef<AbortController | null>(null);
  const saving = useRef<Promise<void> | null>(null);

  const choose = useCallback(
    (next: boolean) => {
      reading.current?.abort();
      setCollapsed(next);
      savePreference(key, String(next));
      // 连续开合时按点击顺序写入，避免较早的请求覆盖最后一次选择。
      const write = async () => {
        try {
          await request(path, {
            method: "PUT",
            body: jsonBody({ collapsed: next }),
            keepalive: true,
          });
        } catch (error) {
          if (error instanceof ApiError && error.status === 401)
            onUnauthorized();
          else
            toast.add({ type: "error", title: "输入框状态未同步到其他设备" });
        }
      };
      const pending = saving.current ? saving.current.then(write) : write();
      saving.current = pending;
      void pending.then(() => {
        if (saving.current === pending) saving.current = null;
      });
    },
    [key, onUnauthorized],
  );

  useEffect(() => {
    const local = () => readPreference(key) === "true";
    async function refresh() {
      if (reading.current || saving.current) return;
      const controller = new AbortController();
      reading.current = controller;
      try {
        const { collapsed } = await request<{ collapsed: boolean | null }>(
          path,
          {
            signal: controller.signal,
          },
        );
        if (controller.signal.aborted) return;
        if (collapsed === null) {
          // 尚无账号偏好时沿用本机的收起选择，新设备不写入默认值。
          if (local()) choose(true);
          else setCollapsed(false);
        } else {
          setCollapsed(collapsed);
          savePreference(key, String(collapsed));
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setCollapsed((current) => current ?? local());
      } finally {
        if (reading.current === controller) reading.current = null;
      }
    }
    function resume() {
      if (document.visibilityState === "visible") void refresh();
    }
    function sync(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return;
      reading.current?.abort();
      setCollapsed(local());
    }
    void refresh();
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("storage", sync);
    return () => {
      reading.current?.abort();
      reading.current = null;
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("storage", sync);
    };
  }, [choose, key, onUnauthorized]);

  return { collapsed, choose };
}
