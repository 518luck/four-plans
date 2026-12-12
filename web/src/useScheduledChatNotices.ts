import { useEffect } from "react";
import { toast } from "@/components/ui/toast";
import type { ScheduledChatNotice } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import { runPreview } from "./scheduledChatView";

export function useScheduledChatNotices(
  username: string | undefined,
  onOpen: (id: string) => void,
  onUnauthorized: () => void,
) {
  useEffect(() => {
    if (!username) return;
    const controller = new AbortController();
    const { signal } = controller;
    const shown = new Set<string>();
    let pending = false;
    async function collect() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const notices = await request<ScheduledChatNotice[]>(
          "/api/scheduled-tasks/notifications",
          {
            method: "POST",
            body: jsonBody({}),
            signal,
          },
        );
        if (signal.aborted) return;
        for (const notice of notices) {
          const failed = notice.status === "failed";
          const id = toast.add({
            type: failed ? "error" : "success",
            title: `${notice.name} · ${failed ? "运行失败" : "运行完成"}`,
            description: runPreview(notice.preview),
            actionProps: {
              children: "查看",
              onClick: () => {
                onOpen(notice.taskId);
                toast.close(id);
              },
            },
            onClose: () => {
              shown.delete(id);
            },
            timeout: 8000,
          });
          shown.add(id);
        }
      } catch (error) {
        if (
          !signal.aborted &&
          error instanceof ApiError &&
          error.status === 401
        )
          onUnauthorized();
      } finally {
        pending = false;
      }
    }
    void collect();
    const timer = window.setInterval(collect, 60_000);
    document.addEventListener("visibilitychange", collect);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", collect);
      for (const id of shown) toast.close(id);
    };
  }, [username, onOpen, onUnauthorized]);
}
