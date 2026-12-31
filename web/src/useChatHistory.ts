import { useEffect, useMemo, useState } from "react";
import type { AiChatSessionSummary, AiChatSpace } from "../../shared/contracts";
import { ApiError, listAiChatSessions } from "./api.ts";

function sessionOrder(a: AiChatSessionSummary, b: AiChatSessionSummary) {
  return (
    Number(b.pinned) - Number(a.pinned) ||
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

// A saved session takes precedence over an older copy on a later page.
export function mergeChatSessions(
  first: AiChatSessionSummary[],
  rest: AiChatSessionSummary[],
) {
  const known = new Set(first.map(({ id }) => id));
  return [...first, ...rest.filter(({ id }) => !known.has(id))].sort(
    sessionOrder,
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
  byId: Map<string, AiChatSessionSummary>;
  visible: Map<string, string | undefined>;
  changed: Set<string>;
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
    byId: new Map(),
    visible: new Map(),
    changed: new Set(),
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
      changed: new Set(),
      loading: true,
      error: "",
      // A new search term replaces the previous results instead of appending.
      ...(current.term === request.term
        ? {}
        : { visible: new Map(), nextCursor: null }),
    }));
    void listAiChatSessions(space, request.cursor, request.term)
      .then((page) => {
        if (!active) return;
        setState((current) => {
          const byId = new Map(current.byId);
          const visible = new Map(
            request.term && !request.cursor ? [] : current.visible,
          );
          for (const { match, ...item } of page.sessions) {
            // Keep writes completed since this request started, including
            // deletions, while still accepting the rest of the page.
            if (current.changed.has(item.id)) {
              if (!byId.has(item.id)) continue;
            } else if (!visible.has(item.id) || request.refresh) {
              byId.set(item.id, item);
            }
            visible.set(item.id, match);
          }
          return {
            ...current,
            byId,
            visible,
            nextCursor: page.nextCursor,
            loading: false,
          };
        });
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

  const sessions = useMemo(
    () =>
      Array.from(state.visible, ([id, match]) => {
        const item = state.byId.get(id)!;
        return match === undefined ? item : { ...item, match };
      }).sort(sessionOrder),
    [state.byId, state.visible],
  );
  return {
    byId: state.byId,
    sessions,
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
      setState((current) => ({
        ...current,
        byId: new Map(current.byId).set(session.id, session),
        changed: current.loading
          ? new Set(current.changed).add(session.id)
          : current.changed,
        // A selected session can be outside the current search results.
        visible: current.term
          ? current.visible
          : new Map(current.visible).set(session.id, undefined),
      })),
    remove: (id: string) =>
      setState((current) => {
        const byId = new Map(current.byId);
        const visible = new Map(current.visible);
        byId.delete(id);
        visible.delete(id);
        return {
          ...current,
          byId,
          visible,
          changed: current.loading
            ? new Set(current.changed).add(id)
            : current.changed,
        };
      }),
  };
}
