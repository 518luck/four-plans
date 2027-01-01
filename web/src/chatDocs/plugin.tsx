import type { Context } from "@deepseek-ai/cordis";
import {
  dockPaneIds,
  findTabPane,
} from "@deepseek-ai/dsh-client-ui-dockkit/client";
import { lazy, useState, useSyncExternalStore } from "react";
import {
  Ellipsis,
  File,
  LoaderCircle,
  PanelRightClose,
  PanelRightOpen,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import LazySection from "../LazySection";
import type { ChatDock } from "../chatDock/dock";
import type { ChatSlotProps, TabProps } from "../chatPlugins/host";
import type { ChatDocSummary } from "../../../shared/chatDocs";
import { ApiError } from "../api";
import { HostArtifactLibrary } from "../chatHostArtifacts/plugin";

const Document = lazy(() => import("./Document"));
export const docsUrl = (sessionId: string) =>
  "/api/chat/sessions/" + encodeURIComponent(sessionId) + "/docs";

/** Merge a directory read with local edits without losing newer titles or tabs. */
export function mergeDocList(
  current: ChatDocSummary[],
  rows: ChatDocSummary[],
): ChatDocSummary[] {
  const merged = new Map(current.map((doc) => [doc.id, doc]));
  for (const row of rows) {
    const local = merged.get(row.id);
    if (!local || local.revision < row.revision) merged.set(row.id, row);
  }
  return [...merged.values()].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}

export function DocTabTitle({
  tab,
  dock,
}: {
  tab: TabProps["tab"];
  dock: ChatDock;
}) {
  const docs = useSyncExternalStore(
    dock.docIndex.subscribe,
    dock.docIndex.getSnapshot,
  );
  const match = docs.find((d) => d.id === tab.contentId);
  return (
    <>
      <File className="size-4 shrink-0 text-blue-400" />
      <span className="truncate">
        {match ? match.title || "未命名" : tab.title}
      </span>
      <button
        type="button"
        aria-label="文档标签菜单"
        className="doc-tab-menu"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          // Open DockKit's tab context menu from touch screens too.
          event.currentTarget.dispatchEvent(
            new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
          );
        }}
      >
        <Ellipsis size={16} />
      </button>
    </>
  );
}

export function CreateDocument({
  sessionId,
  dock,
  text,
  library,
  disabled,
}: {
  sessionId: string;
  dock: ChatDock;
  text?: string;
  library?: TabProps["tab"]["id"];
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  async function create() {
    setBusy(true);
    fail("");
    try {
      const { createDoc } = await import("./store");
      const doc = await createDoc(docsUrl(sessionId), text);
      dock.openDoc(doc, library);
    } catch (e) {
      fail(e instanceof ApiError ? e.message : "创建文档失败，请重试");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-2">
      <Button
        variant={text ? "secondary" : "ghost"}
        size={text ? "sm" : "lg"}
        disabled={disabled || busy}
        onClick={create}
      >
        {busy ? (
          <LoaderCircle className="animate-spin" />
        ) : text ? (
          <File />
        ) : (
          <span className="rounded-lg bg-blue-500/10 p-2 text-blue-400">
            <File />
          </span>
        )}
        {text ? "创建文档" : "文档"}
      </Button>
      {error && (
        <div role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </div>
      )}
    </div>
  );
}

function Library({
  library,
  sessionId,
  dock,
  editing,
}: {
  sessionId: string;
  dock: ChatDock;
  editing: boolean;
  library: TabProps["tab"]["id"];
}) {
  return (
    <div className="flex h-full overflow-auto px-6 py-10">
      <div className="m-auto w-full max-w-72 text-foreground">
        <h3 className="text-xs text-muted-foreground">创作新内容</h3>
        <HostArtifactLibrary
          library={library}
          sessionId={sessionId}
          dock={dock}
          editing={editing}
        >
          <CreateDocument
            library={library}
            sessionId={sessionId}
            dock={dock}
            disabled={editing}
          />
        </HostArtifactLibrary>
        <p className="mt-6 text-sm text-muted-foreground">
          创建文档后，可在摘要中打开。
        </p>
      </div>
    </div>
  );
}

function DocTab({
  tab,
  overview,
  sessionId,
  files,
}: TabProps & { sessionId: string }) {
  if (!overview) return null;
  if (tab.kind === "docs") {
    const { dock } = overview;
    const { layout } = dock.surface;
    const pane = findTabPane(layout, tab.id);
    // The library's hidden tab cannot expose DockKit's normal close button.
    const emptySplit =
      pane.host === "dock" &&
      pane.tabs.length === 1 &&
      dockPaneIds(layout).length > 1;
    return (
      <div className="relative h-full">
        {emptySplit && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-1 right-1"
            aria-label="关闭空分栏"
            title="关闭空分栏"
            disabled={files.editing}
            onClick={() => dock.intents.closeTab(tab.id)}
          >
            <X />
          </Button>
        )}
        {sessionId ? (
          <Library
            library={tab.id}
            sessionId={sessionId}
            dock={dock}
            editing={files.editing}
          />
        ) : (
          <p className="flex h-full items-center justify-center p-6 text-sm text-muted">
            发送第一条消息后，即可在这里创建文档或作品。
          </p>
        )}
      </div>
    );
  }
  if (tab.kind !== "doc" || !/^[a-f0-9]{24}$/.test(tab.contentId)) return null;
  return (
    <LazySection
      key={tab.contentId}
      fallback={
        <div role="status" className="p-5 text-muted-foreground">
          正在打开文档…
        </div>
      }
    >
      <Document
        url={docsUrl(sessionId) + "/" + tab.contentId}
        dock={overview.dock}
        assistant={overview.assistant || "AI"}
      />
    </LazySection>
  );
}

function Toolbar({ overview, files, started }: ChatSlotProps) {
  if (!overview || !started) return null;
  const { dock } = overview;
  const expanded = dock.surface.layout.expanded;
  // In the side-by-side layout the dock's own collapse button takes this
  // position; in the header (fullscreen, narrow, collapsed) the toggle stays.
  if (expanded && overview.toolbarInDock) return null;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="会话文档"
      title={expanded ? "收起侧边栏" : "会话文档"}
      aria-expanded={expanded}
      disabled={files.editing}
      onClick={() => (expanded ? dock.collapse() : dock.documents())}
    >
      {expanded ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
    </Button>
  );
}

export const docsPlugin = {
  name: "chat-docs",
  inject: ["slots"],
  apply(ctx: Context) {
    ctx.slots.register(
      { name: "chat.toolbar", id: "docs", order: 25 },
      Toolbar,
    );
    ctx.slots.register({ name: "chat.tab", id: "docs", order: 40 }, DocTab);
  },
};
