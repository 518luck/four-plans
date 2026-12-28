import { useLayoutEffect, useRef, type ReactNode } from "react";

function visibleSidebarRect(row: HTMLElement | null) {
  const rect = row?.getBoundingClientRect();
  if (!rect?.height) return;
  const viewport = row
    ?.closest(".ai-chat-sidebar-scroll")
    ?.getBoundingClientRect();
  if (viewport && (rect.top < viewport.top || rect.bottom > viewport.bottom))
    return;
  return rect;
}

function resetHighlight(pill: HTMLElement) {
  if (pill.hidden) return;
  pill.getAnimations().forEach((animation) => animation.cancel());
  pill.hidden = true;
}

// Both fills move outside the clipped panels. On interruption, start from
// the in-flight position, then let the destination row paint its own fill.
function moveHighlight(
  pill: HTMLElement,
  previous: HTMLElement | null,
  current: HTMLElement | null,
  duration: number,
) {
  const from = visibleSidebarRect(pill.hidden ? previous : pill);
  resetHighlight(pill);
  if (
    !from ||
    !current ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const to = visibleSidebarRect(current);
  if (!to) return;

  const bounds = pill.parentElement!.getBoundingClientRect();
  const frame = (rect: DOMRect) => ({
    transform: `translate(${rect.left - bounds.left}px, ${rect.top - bounds.top}px)`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
  pill.hidden = false;
  const move = pill.animate([frame(from), frame(to)], {
    duration,
    easing: "ease-out",
  });
  move.onfinish = () => {
    pill.hidden = true;
  };
}

export default function ChatSidebar({
  id,
  selection,
  layout,
  children,
}: {
  id: string;
  selection: string;
  // Changes when the displayed rows change (for example while searching) so
  // the moving highlight never stays on a row that is no longer shown.
  layout?: string;
  children: ReactNode;
}) {
  const active = useRef<HTMLSpanElement>(null);
  const hover = useRef<HTMLSpanElement>(null);
  const selectedRow = useRef<HTMLElement | null>(null);
  const hoveredRow = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const pill = active.current!;
    const current = pill.parentElement!.querySelector<HTMLElement>(
      '.ai-chat-sidebar-entry[aria-current], .ai-chat-history-row[data-current="true"]',
    );
    resetHighlight(hover.current!);
    moveHighlight(pill, selectedRow.current, current, 220);
    selectedRow.current = current;
  }, [selection, layout]);

  function clearHover() {
    hoveredRow.current = null;
    resetHighlight(hover.current!);
  }

  return (
    <aside
      id={id}
      className="ai-chat-history"
      aria-label="聊天侧栏"
      onPointerOver={(event) => {
        if (event.pointerType !== "mouse" || !(event.target instanceof Element))
          return;
        const row = event.target.closest<HTMLElement>(
          ".ai-chat-sidebar-entry, .ai-chat-history-row",
        );
        if (!row || row === hoveredRow.current) return;
        moveHighlight(hover.current!, hoveredRow.current, row, 150);
        hoveredRow.current = row;
      }}
      onPointerLeave={clearHover}
      onScrollCapture={() => {
        clearHover();
        resetHighlight(active.current!);
      }}
    >
      <span
        ref={active}
        className="ai-chat-selection"
        aria-hidden="true"
        hidden
      />
      <span ref={hover} className="ai-chat-hover" aria-hidden="true" hidden />
      {children}
    </aside>
  );
}
