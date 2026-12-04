import { useEffect, useState } from "react";
import type { AiChatSessionSummary, AiChatSpace } from "../../shared/contracts";
import { ApiError, listAiChatSessions } from "./api";

export function useChatHistory(space: AiChatSpace, onUnauthorized: () => void) {
  const [sessions, setSessions] = useState<AiChatSessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [request, setRequest] = useState<{ cursor?: string }>({});
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void listAiChatSessions(space, request.cursor)
      .then((page) => {
        if (!active) return;
        setSessions((current) => {
          const known = new Set(current.map(({ id }) => id));
          return [
            ...current,
            ...page.sessions.filter(({ id }) => !known.has(id)),
          ];
        });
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
    retry: () => setRequest({ ...request }),
    loadMore: () => {
      if (nextCursor) setRequest({ cursor: nextCursor });
    },
    save: (session: AiChatSessionSummary) =>
      setSessions((current) => [
        session,
        ...current.filter(({ id }) => id !== session.id),
      ]),
    remove: (id: string) =>
      setSessions((current) => current.filter((item) => item.id !== id)),
  };
}
