import { toast } from "@/components/ui/toast";
import { useEffect, useRef } from "react";
import { LoaderCircle } from "lucide-react";
import type { ChatDock } from "../chatDock/dock";
import {
  CHAT_HOST_ARTIFACT_DEFAULT_TITLES,
  CHAT_HOST_ARTIFACT_TITLE_MAX,
  type ChatHostArtifactType,
} from "../../../shared/chatHostArtifacts";
import { updateHostArtifactTitle } from "./client";
import {
  loadOpenArtifactsStatus,
  openArtifactsSignIn,
  useOpenArtifactsStatus,
} from "./status";
import "./hostArtifact.css";

/**
 * The editable Host page in a DockKit tab. The Host's Shell owns the editor
 * and reports its title to the framing portal (`shell_hello`); the parent only
 * mirrors that title for the tab and the session association.
 */
export function HostArtifactFrame({
  artifactId,
  type,
  sessionId,
  dock,
}: {
  artifactId: string;
  type: ChatHostArtifactType;
  sessionId: string;
  dock: ChatDock;
}) {
  const status = useOpenArtifactsStatus();
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as {
        openArtifacts?: unknown;
        id?: unknown;
        title?: unknown;
        type?: unknown;
      } | null;
      if (
        !data ||
        data.openArtifacts !== "shell_hello" ||
        data.id !== artifactId ||
        data.type !== type ||
        typeof data.title !== "string"
      )
        return;
      const title =
        data.title.trim().slice(0, CHAT_HOST_ARTIFACT_TITLE_MAX) ||
        CHAT_HOST_ARTIFACT_DEFAULT_TITLES[type];
      const previous = dock.artifactIndex
        .getSnapshot()
        .find((artifact) => artifact.artifactId === artifactId);
      if (previous?.title === title) return;
      const stamp = new Date().toISOString();
      dock.rememberArtifact({
        artifactId,
        sessionId,
        type,
        title,
        createdAt: previous?.createdAt ?? stamp,
        updatedAt: stamp,
      });
      void updateHostArtifactTitle(sessionId, artifactId, title).catch(() => {
        if (
          previous &&
          dock.artifactIndex
            .getSnapshot()
            .find((item) => item.artifactId === artifactId)?.title === title
        )
          dock.rememberArtifact(previous);
        toast.add({
          type: "error",
          title: "作品标题同步失败，请重新打开作品后重试",
        });
      });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [artifactId, sessionId, type, dock]);

  if (status === null)
    return (
      <div className="host-artifact-message" role="status">
        <LoaderCircle className="animate-spin" size={18} />
        <p>正在打开作品…</p>
      </div>
    );
  if (!status.configured)
    return (
      <div className="host-artifact-message">
        <p>Open Artifacts 服务未配置。</p>
      </div>
    );
  if (!status.available)
    return (
      <div className="host-artifact-message">
        <p>Open Artifacts 服务暂时不可用。</p>
        <button onClick={() => void loadOpenArtifactsStatus()}>重试</button>
      </div>
    );
  if (!status.signedIn)
    return (
      <div className="host-artifact-message">
        <p>请先登录 Open Artifacts 服务。</p>
        <button onClick={openArtifactsSignIn}>登录 Open Artifacts</button>
      </div>
    );
  return (
    <iframe
      ref={frame}
      className="host-artifact-frame"
      src={"/a/" + encodeURIComponent(artifactId)}
      title="作品编辑器"
      allow="clipboard-write; fullscreen"
      allowFullScreen
    />
  );
}
