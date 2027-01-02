import { Archives } from "./Archives";
import type { Context } from "@deepseek-ai/cordis";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { LoaderCircle, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import type { ChatDock } from "../chatDock/dock";
import type { TabProps } from "../chatPlugins/host";
import { ApiError } from "../api";
import { HostArtifactFrame } from "./HostArtifactFrame";
import { artifactLabel, HostArtifactIcon } from "./TabTitle";
import { createHostArtifact, listHostArtifacts } from "./client";
import {
  loadOpenArtifactsStatus,
  openArtifactsSignIn,
  useOpenArtifactsStatus,
} from "./status";
import {
  CHAT_HOST_ARTIFACT_ID,
  isChatHostArtifactType,
  type ChatHostArtifactType,
} from "../../../shared/chatHostArtifacts";

const entries = [
  {
    type: "design",
    label: "设计",
    color: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  },
  {
    type: "slides",
    label: "幻灯片",
    color: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
  },
  {
    type: "sheets",
    label: "电子表格",
    color: "bg-green-500/10 text-green-600 dark:text-green-400",
  },
] as const;

/** One entry in the 2×2 "创作新内容" grid. */
export const creationTileClass =
  "h-10 w-full justify-start gap-2.5 px-2.5 font-normal";

export function CreationTileIcon({
  color,
  busy,
  children,
}: {
  color: string;
  busy: boolean;
  children: ReactNode;
}) {
  return (
    <span className={"rounded-md p-1.5 " + color}>
      {busy ? <LoaderCircle className="size-4 animate-spin" /> : children}
    </span>
  );
}

export function HostArtifactLibrary({
  sessionId,
  dock,
  library,
  editing,
  children,
  refreshKey = "",
}: {
  sessionId: string;
  dock: ChatDock;
  library: TabProps["tab"]["id"];
  editing: boolean;
  children?: ReactNode;
  /** Refetches the list when a chat turn commits, e.g. after the agent creates one. */
  refreshKey?: string;
}) {
  const status = useOpenArtifactsStatus();
  const { artifactIndex } = dock;
  const items = useSyncExternalStore(
    artifactIndex.subscribe,
    artifactIndex.getSnapshot,
  );
  const [busy, setBusy] = useState<ChatHostArtifactType>();
  const [retry, reload] = useState(0);
  const signedIn = status?.signedIn;
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    listHostArtifacts(sessionId, controller.signal)
      .then(({ artifacts }) => {
        if (controller.signal.aborted) return;
        const merged = new Map(
          artifactIndex.getSnapshot().map((item) => [item.artifactId, item]),
        );
        for (const item of artifacts) {
          if (
            item.sessionId !== sessionId ||
            !isChatHostArtifactType(item.type) ||
            !CHAT_HOST_ARTIFACT_ID.test(item.artifactId)
          )
            continue;
          const local = merged.get(item.artifactId);
          if (!local || local.updatedAt < item.updatedAt)
            merged.set(item.artifactId, item);
        }
        artifactIndex.set(
          [...merged.values()].sort((a, b) =>
            b.updatedAt.localeCompare(a.updatedAt),
          ),
        );
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        const id = toast.add({
          type: "error",
          title: cause instanceof ApiError ? cause.message : "作品列表读取失败",
          actionProps: {
            children: "重试",
            onClick: () => {
              toast.close(id);
              reload((n) => n + 1);
            },
          },
          timeout: 6500,
        });
      });
    return () => controller.abort();
  }, [sessionId, artifactIndex, signedIn, retry, refreshKey]);
  async function create(type: ChatHostArtifactType) {
    if (busy || editing) return;
    if (status && !status.configured) {
      toast.add({
        type: "error",
        title: "作品服务尚未配置",
        timeout: 6500,
      });
      return;
    }
    if (status && !status.available) {
      toast.add({
        type: "error",
        title: "作品服务暂时不可用，请稍后重试",
        timeout: 6500,
      });
      return;
    }
    if (status && !status.signedIn) {
      openArtifactsSignIn();
      return;
    }
    setBusy(type);
    try {
      const { artifact } = await createHostArtifact(sessionId, type);
      dock.openHostArtifact(artifact, library);
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.code === "open_artifacts_login_required"
      )
        await loadOpenArtifactsStatus();
      toast.add({
        type: "error",
        title:
          cause instanceof ApiError
            ? cause.message
            : "创建作品失败，请稍后重试",
        timeout: 6500,
      });
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <>
      <div className="mt-2.5 grid grid-cols-2">
        {children}
        {entries.map(({ type, label, color }) => (
          <Button
            key={type}
            className={creationTileClass}
            variant="ghost"
            size="lg"
            disabled={editing || !!busy}
            onClick={() => void create(type)}
          >
            <CreationTileIcon color={color} busy={busy === type}>
              <HostArtifactIcon type={type} />
            </CreationTileIcon>
            {label}
          </Button>
        ))}
      </div>
      {status?.configured && !status.available ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void loadOpenArtifactsStatus()}
        >
          作品服务不可用，重试
        </Button>
      ) : (
        status?.available &&
        !signedIn && (
          <Button
            className="mt-2"
            variant="ghost"
            disabled={editing}
            onClick={openArtifactsSignIn}
          >
            <LogIn />
            登录后使用设计、幻灯片和表格
          </Button>
        )
      )}
      {signedIn && items.length > 0 && (
        <section className="mt-6">
          <h3 className="mb-2 text-xs text-muted-foreground">此会话的作品</h3>
          {items.map((item) => (
            <div className="flex items-center" key={item.artifactId}>
              <Button
                className="min-w-0 flex-1 justify-start"
                variant="ghost"
                disabled={editing}
                onClick={() => dock.openHostArtifact(item, library)}
              >
                <HostArtifactIcon type={item.type} />
                <span className="truncate">{artifactLabel(item, items)}</span>
              </Button>
              <Archives
                label={artifactLabel(item, items)}
                artifact={item}
                disabled={editing}
                onRestore={(copy) => dock.openHostArtifact(copy, library)}
              />
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function ArtifactTab({
  tab,
  overview,
  sessionId,
}: TabProps & { sessionId: string }) {
  if (
    !overview ||
    !sessionId ||
    !isChatHostArtifactType(tab.kind) ||
    !CHAT_HOST_ARTIFACT_ID.test(tab.contentId)
  )
    return null;
  return (
    <HostArtifactFrame
      key={tab.contentId}
      artifactId={tab.contentId}
      type={tab.kind}
      sessionId={sessionId}
      dock={overview.dock}
    />
  );
}

export const hostArtifactsPlugin = {
  name: "chat-host-artifacts",
  inject: ["slots"],
  apply(ctx: Context) {
    ctx.slots.register(
      { name: "chat.tab", id: "host-artifacts", order: 45 },
      ArtifactTab,
    );
  },
};
