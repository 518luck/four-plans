import { toast } from "@/components/ui/toast";
import { useEffect, useRef } from "react";
import { LoaderCircle } from "lucide-react";
import { errorFields, logger } from "../../../shared/logger.ts";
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

const logWindowMs = 10_000;
const logged = new Map<string, number>();

function rateLimitedLog(key: string, entry: Parameters<typeof logger.warn>[0]) {
  const now = Date.now();
  const previous = logged.get(key);
  if (previous !== undefined && now - previous < logWindowMs) return;
  logged.set(key, now);
  logger.warn(entry);
}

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
  const loaded = useRef(false);
  const greeted = useRef(false);
  const failed = useRef(false);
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
      if (!data || data.openArtifacts !== "shell_hello") return;
      if (
        data.id !== artifactId ||
        data.type !== type ||
        typeof data.title !== "string"
      ) {
        rateLimitedLog(`handshake:${artifactId}`, {
          event: "artifacts.handshake_failed",
          artifactId,
          type,
          reason:
            data.id !== artifactId
              ? "id_mismatch"
              : data.type !== type
                ? "type_mismatch"
                : "invalid_title",
          ...errorFields(new Error("作品握手校验失败")),
        });
        return;
      }
      greeted.current = true;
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

  const frameReady =
    !!status?.configured && status.available && status.signedIn;
  useEffect(() => {
    if (!frameReady) return;
    loaded.current = false;
    greeted.current = false;
    failed.current = false;
    const timer = window.setTimeout(() => {
      if (greeted.current || failed.current) return;
      if (loaded.current) {
        rateLimitedLog(`handshake:${artifactId}`, {
          event: "artifacts.handshake_failed",
          artifactId,
          type,
          reason: "timeout",
          ...errorFields(new Error("作品握手超时")),
        });
      } else {
        rateLimitedLog(`frame:${artifactId}`, {
          event: "artifacts.frame_failed",
          artifactId,
          type,
          route: "/a/:id",
          reason: "timeout",
          ...errorFields(new Error("作品编辑器加载超时")),
        });
      }
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [frameReady, artifactId, type]);

  useEffect(() => {
    const node = frame.current;
    if (!frameReady || !node) return;
    const onLoad = () => {
      loaded.current = true;
    };
    const onError = () => {
      failed.current = true;
      rateLimitedLog(`frame:${artifactId}`, {
        event: "artifacts.frame_failed",
        artifactId,
        type,
        route: "/a/:id",
        reason: "load_error",
        ...errorFields(new Error("作品编辑器加载失败")),
      });
    };
    node.addEventListener("load", onLoad);
    node.addEventListener("error", onError);
    return () => {
      node.removeEventListener("load", onLoad);
      node.removeEventListener("error", onError);
    };
  }, [frameReady, artifactId, type]);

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
