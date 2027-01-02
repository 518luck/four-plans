import type { Context } from "@deepseek-ai/cordis";
import { lazy, useState, useSyncExternalStore } from "react";
import { Ellipsis, File, PanelRightClose, PanelRightOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { errorFields, logger } from "../../../shared/logger.ts";
import LazySection from "../LazySection";
import type { ChatDock } from "../chatDock/dock";
import type { ChatSlotProps, TabProps } from "../chatPlugins/host";
import type { ChatDocSummary } from "../../../shared/chatDocs";
import { ApiError } from "../api";
import {
  CreationTileIcon,
  creationTileClass,
  HostArtifactLibrary,
} from "../chatHostArtifacts/plugin";
import { DockTabLabel } from "../chatDock/TabLabel";
import { SessionOutputs } from "./Outputs";

const Document = lazy(() => import("./Document"));
const docsUrl = (sessionId: string) =>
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
  const title = match ? match.title || "未命名" : tab.title;
  return (
    <DockTabLabel
      title={title}
      icon={<File className="size-4 shrink-0 text-blue-400" />}
      menu={
        <button
          type="button"
          aria-label="文档标签菜单"
          className="doc-tab-menu"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            // Open DockKit's tab context menu from touch screens too.
            event.currentTarget.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
              }),
            );
          }}
        >
          <Ellipsis size={16} />
        </button>
      }
    />
  );
}

export function CreateDocument({
  sessionId,
  dock,
  library,
  disabled,
}: {
  sessionId: string;
  dock: ChatDock;
  library?: TabProps["tab"]["id"];
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    try {
      const { createDoc } = await import("./store");
      const doc = await createDoc(docsUrl(sessionId));
      dock.openDoc(doc, library);
    } catch (e) {
      if (!(e instanceof ApiError))
        logger.warn({
          event: "chat.doc_create_failed",
          ...errorFields(e, [sessionId]),
        });
      toast.add({
        type: "error",
        title: e instanceof ApiError ? e.message : "创建文档失败，请重试",
        timeout: 6500,
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-w-0">
      <Button
        variant="ghost"
        size="lg"
        className={creationTileClass}
        disabled={disabled || busy}
        onClick={create}
      >
        <CreationTileIcon
          color="bg-blue-500/10 text-blue-600 dark:text-blue-400"
          busy={busy}
        >
          <File />
        </CreationTileIcon>
        文档
      </Button>
    </div>
  );
}

export function Library({
  library,
  sessionId,
  dock,
  editing,
  messages,
  files,
}: {
  sessionId: string;
  dock: ChatDock;
  editing: boolean;
  library: TabProps["tab"]["id"];
  messages: ChatSlotProps["messages"];
  files: Pick<ChatSlotProps["files"], "show">;
}) {
  return (
    <div className="flex h-full overflow-auto px-6 py-10">
      <div className="m-auto w-full max-w-[244px] text-foreground">
        <SessionOutputs
          messages={messages}
          editing={editing}
          onOpen={files.show}
        />
        <h3 className="px-2.5 text-xs text-muted-foreground">创作新内容</h3>
        <HostArtifactLibrary
          library={library}
          sessionId={sessionId}
          dock={dock}
          editing={editing}
          refreshKey={messages.at(-1)?.id ?? ""}
        >
          <CreateDocument
            library={library}
            sessionId={sessionId}
            dock={dock}
            disabled={editing}
          />
        </HostArtifactLibrary>
        <div className="mt-5 px-2.5">
          <p className="text-sm text-muted-foreground">
            打开文件、Artifact 或页面，即可在此处查看。
          </p>
        </div>
      </div>
    </div>
  );
}

function DocTab({
  tab,
  overview,
  sessionId,
  files,
  messages,
}: TabProps & { sessionId: string }) {
  if (!overview) return null;
  if (tab.kind === "docs")
    return sessionId ? (
      <Library
        library={tab.id}
        sessionId={sessionId}
        dock={overview.dock}
        editing={files.editing}
        messages={messages}
        files={files}
      />
    ) : (
      <p className="flex h-full items-center justify-center p-6 text-sm text-muted">
        发送第一条消息后，即可在这里创建文档或作品。
      </p>
    );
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
