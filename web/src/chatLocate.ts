export const LOCATE_SCROLL_MARGIN = 20;
// Matches the chat-locate-highlight animation in ai-chat.css.
export const LOCATE_HIGHLIGHT_MS = 1500;

export type LocateScroll = (
  messageId: string,
  options: {
    align: "start";
    behavior: ScrollBehavior;
    scrollMargin: number;
  },
) => boolean;

export function locateDuration(distance: number) {
  return Math.min(850, 280 + Math.sqrt(Math.max(0, distance)) * 5.2);
}

export function locateEase(progress: number) {
  const value = Math.min(1, Math.max(0, progress));
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

export function findLocateTarget(pane: HTMLElement, messageId: string) {
  return (
    [
      ...pane.querySelectorAll<HTMLElement>(
        '[data-slot="message-scroller-item"][data-message-id]',
      ),
    ].find((item) => item.dataset.messageId === messageId) ?? null
  );
}

export function animateLocate({
  pane,
  target,
  messageId,
  scrollToMessage,
}: {
  pane: HTMLElement;
  target: HTMLElement;
  messageId: string;
  scrollToMessage: LocateScroll;
}) {
  const items = [
    ...pane.querySelectorAll<HTMLElement>(
      '[data-slot="message-scroller-item"]',
    ),
  ];
  const index = items.indexOf(target);
  if (index < 0) return () => {};

  const paneRect = pane.getBoundingClientRect();
  const visible = (item: HTMLElement) => {
    const rect = item.getBoundingClientRect();
    return rect.bottom > paneRect.top && rect.top < paneRect.bottom;
  };
  const anchor = items.find(visible);
  let end = index;
  // Measure every item the viewport will cross, not only the target, so the
  // rendered layout stays put while the scroll is in flight.
  for (let item = index + 1; item < items.length; item++)
    if (visible(items[item])) end = item;

  const measured = items.slice(0, end + 1);
  const previous = measured.map((item) => item.style.contentVisibility);
  const restore = () => {
    measured.forEach((item, i) => {
      item.style.contentVisibility = previous[i];
    });
  };

  // content-visibility estimates hide the real heights of offscreen items.
  // Keep the measured items rendered until the scroll settles, and compensate
  // for their height changes so the starting viewport does not jump.
  for (const item of measured) item.style.contentVisibility = "visible";
  const anchorTop = anchor
    ? anchor.getBoundingClientRect().top - paneRect.top
    : null;
  void pane.scrollHeight;
  if (anchor && anchorTop !== null) {
    const shifted = anchor.getBoundingClientRect().top - paneRect.top;
    pane.scrollTop += shifted - anchorTop;
  }

  const start = pane.scrollTop;
  scrollToMessage(messageId, {
    align: "start",
    behavior: "instant",
    scrollMargin: LOCATE_SCROLL_MARGIN,
  });
  const destination = pane.scrollTop;
  const expectedTop = target.getBoundingClientRect().top - paneRect.top;
  pane.scrollTop = start;

  const distance = Math.abs(destination - start);
  if (distance <= 1) {
    restore();
    target.setAttribute("data-located", "");
    const timer = window.setTimeout(
      () => target.removeAttribute("data-located"),
      LOCATE_HIGHLIGHT_MS + 100,
    );
    return () => {
      window.clearTimeout(timer);
      target.removeAttribute("data-located");
    };
  }

  const duration = locateDuration(distance);
  let frame = 0;
  let highlightTimer: number | undefined;
  let stopped = false;
  let finished = false;

  const stopListening = () => {
    window.removeEventListener("wheel", interrupt);
    window.removeEventListener("touchstart", interrupt);
    window.removeEventListener("pointerdown", interrupt);
    window.removeEventListener("keydown", interrupt);
  };
  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    stopListening();
    restore();
    if (highlightTimer !== undefined) {
      window.clearTimeout(highlightTimer);
      highlightTimer = undefined;
    }
    target.removeAttribute("data-located");
  };
  const flash = () => {
    target.setAttribute("data-located", "");
    highlightTimer = window.setTimeout(() => {
      highlightTimer = undefined;
      target.removeAttribute("data-located");
    }, LOCATE_HIGHLIGHT_MS + 100);
  };
  const finish = () => {
    if (stopped || finished) return;
    finished = true;
    stopListening();
    restore();
    const top = target.getBoundingClientRect().top - paneRect.top;
    if (Math.abs(top - expectedTop) > 1)
      scrollToMessage(messageId, {
        align: "start",
        behavior: "instant",
        scrollMargin: LOCATE_SCROLL_MARGIN,
      });
    flash();
  };

  function interrupt() {
    if (finished) return;
    cleanup();
  }

  let startedAt: number | undefined;
  const tick = (now: number) => {
    if (stopped) return;
    startedAt ??= now;
    const progress = Math.min(1, (now - startedAt) / duration);
    pane.scrollTop = start + (destination - start) * locateEase(progress);
    if (progress < 1) {
      frame = requestAnimationFrame(tick);
    } else {
      finish();
    }
  };

  window.addEventListener("wheel", interrupt, { passive: true });
  window.addEventListener("touchstart", interrupt, { passive: true });
  window.addEventListener("pointerdown", interrupt);
  window.addEventListener("keydown", interrupt);
  frame = requestAnimationFrame(tick);
  return cleanup;
}
