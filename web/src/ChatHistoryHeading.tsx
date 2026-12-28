import { useEffect, useRef } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { AI_CHAT_SEARCH_LIMIT } from "../../shared/contracts";
import { CollapsibleTrigger } from "@/components/ui/collapsible";

// Mirrors DSH's session search: collapsed to an icon beside the section title,
// then the title fades out while the search field takes over the same row.
export default function ChatHistoryHeading({
  searchOpen,
  query,
  onOpenChange,
  onQueryChange,
}: {
  searchOpen: boolean;
  query: string;
  onOpenChange: (open: boolean) => void;
  onQueryChange: (query: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) input.current?.focus({ preventScroll: true });
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    function closeOutside(event: MouseEvent) {
      if (root.current?.contains(event.target as Node)) return;
      if (query.trim()) return;
      onOpenChange(false);
    }
    document.addEventListener("click", closeOutside, true);
    return () => document.removeEventListener("click", closeOutside, true);
  }, [searchOpen, query, onOpenChange]);

  function close(restoreFocus: boolean) {
    onQueryChange("");
    onOpenChange(false);
    if (restoreFocus) button.current?.focus({ preventScroll: true });
  }

  function open() {
    if (!searchOpen) onOpenChange(true);
    else input.current?.focus({ preventScroll: true });
  }

  return (
    <div className="ai-chat-history-heading">
      <h2 className={`ai-chat-history-label${searchOpen ? " is-hidden" : ""}`}>
        <CollapsibleTrigger className="ai-chat-history-toggle">
          最近 <ChevronDown size={13} aria-hidden="true" />
        </CollapsibleTrigger>
      </h2>
      <div
        ref={root}
        className={`ai-chat-history-search${searchOpen ? " is-expanded" : ""}`}
        onClick={(event) => {
          if (searchOpen && event.target !== event.currentTarget) return;
          open();
        }}
      >
        <button
          ref={button}
          type="button"
          className="ai-chat-history-search-button"
          aria-label="搜索会话"
          aria-expanded={searchOpen}
          title="搜索会话"
          onClick={(event) => {
            event.stopPropagation();
            open();
          }}
        >
          <Search size={searchOpen ? 11 : 14} aria-hidden="true" />
        </button>
        <input
          ref={input}
          type="search"
          className="ai-chat-history-search-input"
          aria-label="搜索会话"
          placeholder="搜索会话"
          aria-hidden={searchOpen ? undefined : true}
          tabIndex={searchOpen ? 0 : -1}
          autoComplete="off"
          value={query}
          onChange={(event) => {
            // 原生 maxlength 按 UTF-16 计数，会提前截断含表情的搜索词。
            const value = event.target.value;
            const term = [...value.trim()];
            onQueryChange(
              term.length > AI_CHAT_SEARCH_LIMIT
                ? term.slice(0, AI_CHAT_SEARCH_LIMIT).join("")
                : value,
            );
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            close(true);
          }}
        />
        {searchOpen && (
          <button
            type="button"
            className="ai-chat-history-search-clear"
            aria-label="清除搜索"
            title="清除搜索"
            onClick={(event) => {
              event.stopPropagation();
              close(true);
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
