import { errorFields, logger } from "../../../shared/logger.ts";
import SelectField from "../SelectField";
import { lazy, useMemo, useState, useEffect, type MouseEvent } from "react";
import { Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError, request } from "../api";
import { artifactAddress, type FileResources } from "./resources";
import LazySection from "../LazySection";
import { originalFile, replyFiles, type ChatArtifact } from "./artifacts";
import type { AiChatMessage } from "../../../shared/contracts";
import { loading, ViewerFailure } from "./Viewer";
import "./files.css";
import type { ChatDock } from "../chatDock/dock";
import type { TabRecord } from "@deepseek-ai/dsh-client-ui-dockkit/client";

const viewers = {
  docx: lazy(() => import("./Word")),
  xlsx: lazy(() => import("./Excel")),
  pptx: lazy(() => import("./Slides")),
  pdf: lazy(() => import("./Pdf")),
};

export function useChatFiles(
  dock: ChatDock,
  sessionId: string,
  messages: AiChatMessage[],
  onUnauthorized: () => void,
) {
  const artifacts = useMemo(() => messages.flatMap(replyFiles), [messages]);
  const originals = useMemo(
    () =>
      messages.flatMap((m) =>
        (m.attachments ?? []).flatMap(
          (file) => originalFile(sessionId, file) ?? [],
        ),
      ),
    [sessionId, messages],
  );
  const [editor, setEditor] = useState("");
  useEffect(() => setEditor(""), [sessionId]);
  const editing = !!editor;
  const show = (file: ChatArtifact) => {
    if (!editing) dock.open("artifact", file.name, file.url);
  };
  function onClick(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    const href = (event.target as Element)
      .closest(".ai-chat-markdown a")
      ?.getAttribute("href");
    const file = artifacts.find((item) => item.url === href);
    if (!file) return;
    event.preventDefault();
    show(file);
  }
  function renderFile(resources: FileResources, tab: TabRecord) {
    const active =
      artifacts.find((file) => file.url === tab.contentId) ??
      originals.find((file) => file.url === tab.contentId);
    if (!active) return <p className="p-3">当前会话中找不到这个文件</p>;
    return (
      <div className="chat-files" aria-label="会话文件">
        <FileContent
          {...resources}
          artifact={active}
          locked={!!active.original || (editing && editor !== tab.id)}
          editing={editor === tab.id}
          setEditing={(value) => setEditor(value ? tab.id : "")}
          onUnauthorized={onUnauthorized}
        />
      </div>
    );
  }
  return { onClick, renderFile, editing, show };
}

function FileContent({
  useResource,
  saveArtifact,
  artifact,
  editing,
  locked,
  setEditing,
  onUnauthorized,
}: FileResources & {
  artifact: ChatArtifact;
  editing: boolean;
  locked: boolean;
  setEditing: (editing: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [version, reset] = useState(0);
  const [revisions, versions] =
    useState<{ id: number; replacedAt: string }[]>();
  const [revision, view] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const Viewer = viewers[artifact.format];
  const { url, name } = artifact;
  const selected = revision ? url + "/versions/" + revision : url;
  const address = artifactAddress(selected);
  async function loadHistory() {
    try {
      versions(
        await request<{ id: number; replacedAt: string }[]>(url + "/versions"),
      );
    } catch (e) {
      toast.add({ type: "error", title: (e as Error).message, timeout: 6500 });
    }
  }
  const { value: data, failure } = useResource<"chat-artifact">(address);
  useEffect(() => {
    if (failure?.cause instanceof ApiError && failure.cause.status === 401)
      onUnauthorized();
  }, [failure, onUnauthorized]);
  const message = failure?.message;
  function cancel() {
    setEditing(false);
    reset((n) => n + 1);
  }
  async function save(exportBytes: () => Promise<ArrayBuffer>) {
    setSaving(true);
    try {
      const bytes = await exportBytes();
      await saveArtifact(address, bytes);
      versions(undefined);
      setSaved(true);
      cancel();
    } catch (cause) {
      if (!(cause instanceof ApiError))
        logger.warn({
          event: "chat.file_export_failed",
          format: artifact.format,
          ...errorFields(cause, [name, url]),
        });
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else
        toast.add({
          type: "error",
          title:
            cause instanceof ApiError ? cause.message : "未能导出文件，请重试",
          timeout: 6500,
        });
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      {!editing && (
        <div className="chat-file-versions">
          {!artifact.original &&
            ["docx", "xlsx"].includes(artifact.format) &&
            (revisions === undefined ? (
              <button onClick={() => void loadHistory()}>版本历史</button>
            ) : revisions.length ? (
              <SelectField
                aria-label="版本历史"
                value={revision}
                onValueChange={view}
                size="sm"
                items={[
                  { value: "", label: "当前版本" },
                  ...revisions.map((entry, i) => ({
                    value: String(entry.id),
                    label:
                      "历史版本 " +
                      (revisions.length - i) +
                      " · " +
                      new Date(entry.replacedAt).toLocaleString("zh-CN"),
                  })),
                ]}
              />
            ) : (
              <span>暂无历史版本</span>
            ))}
          <a
            className={buttonVariants({
              variant: "ghost",
              size: "icon-sm",
              className: "ml-auto",
            })}
            href={selected}
            download={name}
            title={revision ? "下载此版本" : "下载文件"}
            aria-label={revision ? "下载此版本" : "下载文件"}
          >
            <Download />
          </a>
        </div>
      )}
      {message && (
        <p role="alert" className="p-3 text-sm text-destructive">
          {message}
        </p>
      )}
      {saved && (
        <span role="status" className="p-2 text-sm">
          已保存，可下载最新文件。
        </span>
      )}
      {saving && (
        <span role="status" className="p-2 text-sm">
          正在保存…
        </span>
      )}
      <div className="chat-file-body" inert={saving}>
        {data ? (
          <LazySection
            key={selected + ":" + version}
            fallback={loading}
            failure={<ViewerFailure cancel={editing ? cancel : undefined} />}
          >
            <Viewer
              name={name}
              data={data}
              editing={editing}
              readOnly={!!revision || locked}
              edit={() => {
                setSaved(false);
                setEditing(true);
              }}
              cancel={cancel}
              save={save}
            />
          </LazySection>
        ) : (
          !message && loading
        )}
      </div>
    </>
  );
}
