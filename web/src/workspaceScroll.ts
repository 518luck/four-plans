import { errorFields, logger } from "../../shared/logger.ts";
import { readPreference, savePreference } from "./localPreferences.ts";
import type { View } from "./SidebarQuickRail";

type Positions = Record<string, { top: number; left: number }>;

function takePositions(key: string, view: View): Positions | undefined {
  const saved = readPreference(key, "sessionStorage");
  if (!saved) return;
  savePreference(key, null, "sessionStorage");
  const navigation = performance.getEntriesByType("navigation")[0] as
    PerformanceNavigationTiming | undefined;
  if (navigation?.type !== "reload") return;
  try {
    const snapshot = JSON.parse(saved);
    if (snapshot.view === view) return snapshot.positions;
  } catch (error) {
    logger.warn({ event: "workspace.scroll_invalid", ...errorFields(error) });
  }
}

function scrollAreas(main: HTMLElement) {
  const areas = new Map([
    ["document", document.documentElement],
    ["main", main],
  ]);
  for (const el of main.querySelectorAll<HTMLElement>("[data-scroll-area]"))
    areas.set(el.dataset.scrollArea!, el);
  return areas;
}

function restore(main: HTMLElement, positions: Positions) {
  const pending = new Map(
    Object.entries(positions).filter(
      ([, p]) => Number.isFinite(p?.top) && Number.isFinite(p?.left),
    ),
  );
  if (!pending.size) return;
  const input = new AbortController();
  const resize = new ResizeObserver(apply);
  const mount = new MutationObserver(apply);

  function stop() {
    input.abort();
    resize.disconnect();
    mount.disconnect();
  }

  function apply() {
    const areas = scrollAreas(main);
    for (const [key, position] of pending) {
      const el = areas.get(key);
      if (!el) continue;
      const { top, left } = position;
      el.scrollTo({ top, left, behavior: "instant" });
      if (
        Math.abs(el.scrollTop - top) < 1 &&
        Math.abs(el.scrollLeft - left) < 1
      )
        pending.delete(key);
    }
    if (!pending.size) stop();
    else if ([...pending.keys()].every((key) => areas.has(key)))
      mount.disconnect();
  }

  // 主内容会随异步数据增高，固定高度的列表则可能稍后才挂载。
  const content = main.querySelector(".workspace-content")!;
  resize.observe(content);
  mount.observe(content, { childList: true, subtree: true });
  for (const event of ["wheel", "pointerdown", "keydown"])
    window.addEventListener(event, stop, {
      signal: input.signal,
      capture: true,
      passive: true,
    });
  apply();
  return stop;
}

export function trackWorkspaceScroll(
  main: HTMLElement,
  username: string,
  view: View,
) {
  const key = "four-plans-workspace-scroll-" + username;
  const saved = takePositions(key, view);
  if (view === "chat") return;
  const stop = saved && restore(main, saved);

  function save() {
    const positions: Positions = {};
    for (const [name, el] of scrollAreas(main)) {
      // 热力图默认靠右，手动滚到最左端的 0 也要保存。
      if (el.scrollTop || el.scrollLeft || el.scrollWidth > el.clientWidth)
        positions[name] = { top: el.scrollTop, left: el.scrollLeft };
    }
    savePreference(key, JSON.stringify({ view, positions }), "sessionStorage");
  }

  window.addEventListener("pagehide", save);
  return () => {
    stop?.();
    window.removeEventListener("pagehide", save);
  };
}
