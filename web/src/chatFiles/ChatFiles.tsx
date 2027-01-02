import { errorFields, logger } from "../../../shared/logger.ts";
import {
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
} from "react";
import { Download, PencilLine } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError } from "../api";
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
  const [editableTabs, setEditableTabs] = useState<Record<string, boolean>>({});
  useEffect(() => setEditableTabs({}), [sessionId]);
  const markEditable = useCallback((tabId: string, editable: boolean) => {
    setEditableTabs((current) =>
      current[tabId] === editable
        ? current
        : { ...current, [tabId]: editable },
    );
  }, []);
  const editing = !!editor;
  const fileFor = (tab: TabRecord) =>
    artifacts.find((file) => file.url === tab.contentId) ??
    originals.find((file) => file.url === tab.contentId);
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
    const anchor = (event.target as Element).closest(".ai-chat-markdown a");
    if (!anchor || anchor.hasAttribute("download")) return;
    const href = anchor.getAttribute("href");
    const file = artifacts.find((item) => item.url === href);
    if (!file) return;
    event.preventDefault();
    show(file);
  }
  function renderFile(resources: FileResources, tab: TabRecord) {
    const active = fileFor(tab);
    if (!active) return <p className="p-3">当前会话中找不到这个文件</p>;
    return (
      <div className="chat-files" aria-label="会话文件">
        <FileContent
          {...resources}
          tabId={tab.id}
          artifact={active}
          locked={!!active.original || (editing && editor !== tab.id)}
          editing={editor === tab.id}
          setEditing={(value) => setEditor(value ? tab.id : "")}
          onEditableChange={markEditable}
          onUnauthorized={onUnauthorized}
        />
      </div>
    );
  }
  function renderActions(tab: TabRecord) {
    if (editing) return null;
    const active = fileFor(tab);
    if (!active) return null;
    return (
      <FileActions
        artifact={active}
        canEdit={editableTabs[tab.id] === true}
        edit={() => setEditor(tab.id)}
      />
    );
  }
  return { onClick, renderFile, renderActions, editing, show };
}

function FileActions({
  artifact,
  canEdit,
  edit,
}: {
  artifact: ChatArtifact;
  canEdit: boolean;
  edit: () => void;
}) {
  return (
    <>
      {canEdit && (
        <Button size="sm" variant="outline" onClick={edit}>
          <PencilLine />
          编辑
        </Button>
      )}
      <a
        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        href={artifact.url}
        download={artifact.name}
        title="下载文件"
        aria-label="下载文件"
      >
        <Download />
      </a>
    </>
  );
}

function FileContent({
  useResource,
  saveArtifact,
  tabId,
  artifact,
  editing,
  locked,
  setEditing,
  onEditableChange,
  onUnauthorized,
}: FileResources & {
  tabId: string;
  artifact: ChatArtifact;
  editing: boolean;
  locked: boolean;
  setEditing: (editing: boolean) => void;
  onEditableChange: (tabId: string, editable: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [version, reset] = useState(0);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const Viewer = viewers[artifact.format];
  const { url, name } = artifact;
  const address = artifactAddress(url);
  const handleEditableChange = useCallback(
    (editable: boolean) => onEditableChange(tabId, editable),
    [onEditableChange, tabId],
  );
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
            key={url + ":" + version}
            fallback={loading}
            failure={<ViewerFailure cancel={editing ? cancel : undefined} />}
          >
            <Viewer
              name={name}
              data={data}
              editing={editing}
              readOnly={locked}
              onEditableChange={handleEditableChange}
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
