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
  { type: "design", label: "设计", color: "bg-violet-400/10 text-violet-400" },
  { type: "slides", label: "幻灯片", color: "bg-amber-500/10 text-amber-500" },
  {
    type: "sheets",
    label: "电子表格",
    color: "bg-emerald-500/10 text-emerald-500",
  },
] as const;

export function HostArtifactLibrary({
  sessionId,
  dock,
  library,
  editing,
  children,
}: {
  sessionId: string;
  dock: ChatDock;
  library: TabProps["tab"]["id"];
  editing: boolean;
  children?: ReactNode;
}) {
  const status = useOpenArtifactsStatus();
  const { artifactIndex } = dock;
  const items = useSyncExternalStore(
    artifactIndex.subscribe,
    artifactIndex.getSnapshot,
  );
  const [busy, setBusy] = useState<ChatHostArtifactType>();
  const [error, setError] = useState("");
  const [retry, reload] = useState(0);
  const signedIn = status?.signedIn;
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    setError("");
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
        if (!controller.signal.aborted)
          setError(
            cause instanceof ApiError ? cause.message : "作品列表读取失败",
          );
      });
    return () => controller.abort();
  }, [sessionId, artifactIndex, signedIn, retry]);
  async function create(type: ChatHostArtifactType) {
    if (busy || editing) return;
    setBusy(type);
    setError("");
    try {
      const { artifact } = await createHostArtifact(sessionId, type);
      dock.openHostArtifact(artifact, library);
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.code === "open_artifacts_login_required"
      )
        await loadOpenArtifactsStatus();
      setError(
        cause instanceof ApiError ? cause.message : "创建作品失败，请稍后重试",
      );
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-x-2">
        {children}
        {signedIn &&
          entries.map(({ type, label, color }) => (
            <Button
              key={type}
              className="mt-2 justify-start"
              variant="ghost"
              size="lg"
              disabled={editing || !!busy}
              onClick={() => void create(type)}
            >
              {busy === type ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <span className={"rounded-lg p-2 " + color}>
                  <HostArtifactIcon type={type} />
                </span>
              )}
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
      {error && (
        <div role="alert" className="mt-1 text-xs text-destructive">
          {error}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => reload((n) => n + 1)}
          >
            刷新列表
          </Button>
        </div>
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
