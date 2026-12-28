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

// Wait for typing to pause so each keystroke does not start a request.
const HISTORY_SEARCH_DELAY = 180;

type HistoryRequest = {
  term: string;
  cursor?: string;
  refresh?: boolean;
};

type HistoryState = {
  term: string;
  sessions: AiChatSessionSummary[];
  loading: boolean;
  error: string;
  nextCursor: string | null;
};

export function useChatHistory(space: AiChatSpace, onUnauthorized: () => void) {
  const [query, setQuery] = useState("");
  const term = query.trim();
  const [request, setRequest] = useState<HistoryRequest>({ term: "" });
  const [state, setState] = useState<HistoryState>({
    term: "",
    sessions: [],
    loading: true,
    error: "",
    nextCursor: null,
  });

  useEffect(() => {
    if (term === request.term) return;
    const timer = setTimeout(
      () => setRequest({ term }),
      term ? HISTORY_SEARCH_DELAY : 0,
    );
    return () => clearTimeout(timer);
  }, [term, request.term]);

  useEffect(() => {
    let active = true;
    setState((current) => ({
      ...current,
      term: request.term,
      loading: true,
      error: "",
      // A new search term replaces the previous results instead of appending.
      ...(current.term === request.term
        ? {}
        : { sessions: [], nextCursor: null }),
    }));
    void listAiChatSessions(space, request.cursor, request.term)
      .then((page) => {
        if (!active) return;
        setState((current) => ({
          ...current,
          sessions: request.cursor
            ? mergeChatSessions(current.sessions, page.sessions)
            : // Search results are rebuilt so renamed or removed matches do
              // not linger; recent chats keep local saves and older pages.
              request.term
              ? mergeChatSessions(page.sessions, [])
              : request.refresh
                ? mergeChatSessions(page.sessions, current.sessions)
                : mergeChatSessions(current.sessions, page.sessions),
          nextCursor: page.nextCursor,
          loading: false,
        }));
      })
      .catch((cause: Error) => {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 401) {
          onUnauthorized();
          setState((current) => ({ ...current, loading: false }));
        } else {
          setState((current) => ({
            ...current,
            loading: false,
            error: cause.message,
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [request, space, onUnauthorized]);

  return {
    sessions: state.sessions,
    loading: state.loading,
    error: state.error,
    nextCursor: state.nextCursor,
    // The search term the current results belong to. It updates once the
    // debounced request starts, letting the sidebar ignore stale rows.
    settledTerm: state.term,
    query,
    setQuery,
    refresh: () => setRequest({ term, refresh: true }),
    retry: () => setRequest((current) => ({ ...current })),
    loadMore: () => {
      if (!state.nextCursor || state.loading || state.term !== term) return;
      setRequest({ term, cursor: state.nextCursor });
    },
    save: (session: AiChatSessionSummary) =>
      setState((current) => {
        const existing = current.sessions.find(({ id }) => id === session.id);
        // While searching, only update visible matches. A new chat appears
        // after clearing the search and loading recent sessions again.
        if (current.term && !existing) return current;
        const saved =
          existing?.match !== undefined && session.match === undefined
            ? { ...session, match: existing.match }
            : session;
        return {
          ...current,
          sessions: mergeChatSessions([saved], current.sessions),
        };
      }),
    remove: (id: string) =>
      setState((current) => ({
        ...current,
        sessions: current.sessions.filter((item) => item.id !== id),
      })),
  };
}
