import { useEffect, useState } from "react";
import type { AiChatSessionSummary, AiChatSpace } from "../../shared/contracts";
import { ApiError, listAiChatSessions } from "./api.ts";

// A saved session takes precedence over an older copy on a later page.
export function mergeChatSessions(
  first: AiChatSessionSummary[],
  rest: AiChatSessionSummary[],
) {
  const known = new Set(first.map(({ id }) => id));
  return [...first, ...rest.filter(({ id }) => !known.has(id))].sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      b.updatedAt.localeCompare(a.updatedAt),
  );
}

export function useChatHistory(space: AiChatSpace, onUnauthorized: () => void) {
  const [sessions, setSessions] = useState<AiChatSessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [request, setRequest] = useState<{
    cursor?: string;
    refresh?: boolean;
  }>({});
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void listAiChatSessions(space, request.cursor)
      .then((page) => {
        if (!active) return;
        setSessions((current) =>
          request.refresh
            ? mergeChatSessions(page.sessions, current)
            : mergeChatSessions(current, page.sessions),
        );
        setNextCursor(page.nextCursor);
      })
      .catch((cause: Error) => {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [request, space, onUnauthorized]);

  return {
    sessions,
    loading,
    error,
    nextCursor,
    refresh: () => setRequest({ refresh: true }),
    retry: () => setRequest({ ...request }),
    loadMore: () => {
      if (nextCursor) setRequest({ cursor: nextCursor });
    },
    save: (session: AiChatSessionSummary) =>
      setSessions((current) => mergeChatSessions([session], current)),
    remove: (id: string) =>
      setSessions((current) => current.filter((item) => item.id !== id)),
  };
}
