import { createSidebarRightStore } from "@deepseek-ai/dsh-client-ui-sidebar-right/src/client/stores.ts";
import { pageAddress } from "@deepseek-ai/dsh-client-ui-sidebar-right/src/client/contract/seed.ts";
import type {
  LayoutState,
  DockIntents,
  PaneId,
  TabId,
} from "@deepseek-ai/dsh-client-ui-dockkit/client";
import { useMemo, useSyncExternalStore } from "react";
import { createSnapshotStore } from "@deepseek-ai/dsh-client-store";
import { errorFields, logger } from "../../../shared/logger.ts";
import type { ChatDocSummary } from "../../../shared/chatDocs";
import {
  CHAT_HOST_ARTIFACT_DEFAULT_TITLES,
  isChatHostArtifactType,
  type ChatHostArtifact,
} from "../../../shared/chatHostArtifacts";

const guide = { kind: "guide", title: "摘要" };
// The document library is the dock's home. DockKit keeps a tab in every pane,
// so the library is a real docs tab whose chip is hidden in dock.css; opening
// a document replaces it in that pane. The summary is only opened from its
// own entry.
const library = { kind: "docs", title: "文档" };
const surfaces = createSidebarRightStore(() => library);
/** Drop layouts saved before the split home stopped showing a default tab. */
const dockLayoutVersion = "four-plans-chat-dock-layout-v3";
function resetLegacyDockLayouts() {
  try {
    if (localStorage.getItem(dockLayoutVersion)) return;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith("dsh.sidebar-right.v1."))
        localStorage.removeItem(key);
    }
    localStorage.setItem(dockLayoutVersion, "1");
  } catch (error) {
    logger.warn({
      event: "storage.write_failed",
      area: "localStorage",
      operation: "migrate-dock-layout",
      ...errorFields(error),
    });
    // Storage may be unavailable; the in-memory layout still works.
  }
}
/** Inactive tabs that stay mounted so their editor and unsaved state survive tab switches. */
export function keepsTabMounted(
  tab: { kind: string },
  editing: boolean,
): boolean {
  return (
    tab.kind === "side" ||
    tab.kind === "doc" ||
    isChatHostArtifactType(tab.kind) ||
    editing
  );
}

export function visibleSummary(layout: LayoutState) {
  for (const pane of Object.values(layout.nodes)) {
    if (pane.kind !== "pane" || !pane.activeTabId) continue;
    if (!layout.expanded && pane.host === "dock") continue;
    if (layout.tabs[pane.activeTabId].kind === guide.kind) return pane;
  }
}

export function createDock(id: string) {
  resetLegacyDockLayouts();
  const store = surfaces.create(id || undefined);
  const a = store.actions;
  a.open(id);
  function open(
    kind: string,
    title: string,
    contentId: string,
    paneId?: PaneId,
    replaceTab?: TabId,
  ) {
    let selected;
    const destination = kind === guide.kind && !paneId ? "sidebar" : undefined;
    a.openContent(
      id,
      { kind, title, contentId, paneId, destination, replaceTab },
      (tab) => {
        selected = tab;
      },
    );
    return selected;
  }
  const summary = (pane?: PaneId) =>
    open(guide.kind, guide.title, pageAddress(guide.kind), pane);
  const documents = (pane?: PaneId) =>
    open("docs", "文档", pageAddress("docs"), pane);
  const docIndex = createSnapshotStore<ChatDocSummary[]>([]);
  function rememberDoc({ id, title, revision, updatedAt }: ChatDocSummary) {
    docIndex.set([
      { id, title, revision, updatedAt },
      ...docIndex.getSnapshot().filter((d) => d.id !== id),
    ]);
  }
  const artifactIndex = createSnapshotStore<ChatHostArtifact[]>([]);
  function rememberArtifact(artifact: ChatHostArtifact) {
    artifactIndex.set([
      artifact,
      ...artifactIndex
        .getSnapshot()
        .filter((item) => item.artifactId !== artifact.artifactId),
    ]);
  }
  const intents: DockIntents = {
    addTab: documents,
    focusPane: (p) => a.focusPane(id, p),
    focusTab: (t) => a.focusTab(id, t),
    splitPane: (p) => a.splitPane(id, p),
    closeTab: (t) => a.closeTab(id, t),
    duplicateTab: (t) => a.duplicateTab(id, t),
    floatTab: (t, r) => a.floatTab(id, t, r),
    unfloatPane: (p) => a.unfloatPane(id, p),
    placeTab: (t, p, i) => a.placeTab(id, t, p, i),
    dropTab: (t, p, z) => a.dropTab(id, t, p, z),
    moveFloat: (p, x, y) => a.moveFloat(id, p, x, y),
    resizeFloat: (p, r) => a.resizeFloat(id, p, r),
    resizeSplit: (s, v) => a.resizeSplit(id, s, v),
  };
  return {
    store,
    summary,
    documents,
    openDoc: (doc: ChatDocSummary, library?: TabId) => {
      rememberDoc(doc);
      return open("doc", doc.title || "未命名", doc.id, undefined, library);
    },
    docIndex,
    rememberDoc,
    artifactIndex,
    rememberArtifact,
    openHostArtifact: (artifact: ChatHostArtifact, library?: TabId) => {
      rememberArtifact(artifact);
      return open(
        artifact.type,
        artifact.title || CHAT_HOST_ARTIFACT_DEFAULT_TITLES[artifact.type],
        artifact.artifactId,
        undefined,
        library,
      );
    },
    open,
    intents,
    collapse: () => a.setExpanded(id, false),
    mode: (full: boolean) => a.setMode(id, full ? "fullscreen" : "push"),
    undo: () => a.undo(id),
    redo: () => a.redo(id),
  };
}

export function useDock(id: string) {
  const dock = useMemo(() => createDock(id), [id]);
  const { store } = dock;
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  return { ...dock, surface: state.bySession[id] };
}
export type ChatDock = ReturnType<typeof useDock>;
