import { errorFields, logger } from "../../../shared/logger.ts";
import {
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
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

type EditCommand = {
  tabId: string;
  save: () => void;
  cancel: () => void;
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
  const editCommand = useRef<EditCommand | null>(null);
  const setEditCommand = useCallback((command: EditCommand | null) => {
    editCommand.current = command;
  }, []);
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
          setEditCommand={setEditCommand}
          onUnauthorized={onUnauthorized}
        />
      </div>
    );
  }
  function renderActions(tab: TabRecord) {
    if (editing) {
      if (editor !== tab.id) return null;
      const command = (action: "save" | "cancel") => () => {
        const current = editCommand.current;
        if (current?.tabId === tab.id) current[action]();
      };
      return (
        <FileEditActions
          canSave={editableTabs[tab.id] === true}
          save={command("save")}
          cancel={command("cancel")}
        />
      );
    }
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

function FileEditActions({
  canSave,
  save,
  cancel,
}: {
  canSave: boolean;
  save: () => void;
  cancel: () => void;
}) {
  return (
    <>
      <Button size="sm" disabled={!canSave} onClick={save}>
        保存
      </Button>
      <Button size="sm" variant="outline" onClick={cancel}>
        取消
      </Button>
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
  setEditCommand,
  onUnauthorized,
}: FileResources & {
  tabId: string;
  artifact: ChatArtifact;
  editing: boolean;
  locked: boolean;
  setEditing: (editing: boolean) => void;
  onEditableChange: (tabId: string, editable: boolean) => void;
  setEditCommand: (command: EditCommand | null) => void;
  onUnauthorized: () => void;
}) {
  const [version, reset] = useState(0);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const Viewer = viewers[artifact.format];
  const { url, name } = artifact;
  const address = artifactAddress(url);
  const exporter = useRef<(() => Promise<ArrayBuffer>) | null>(null);
  const handleEditableChange = useCallback(
    (editable: boolean) => onEditableChange(tabId, editable),
    [onEditableChange, tabId],
  );
  const handleExporterChange = useCallback(
    (exportBytes: (() => Promise<ArrayBuffer>) | undefined) => {
      exporter.current = exportBytes ?? null;
    },
    [],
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
    if (saving) return;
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
  useLayoutEffect(() => {
    if (!editing) return;
    setEditCommand({
      tabId,
      save: () => {
        const exportBytes = exporter.current;
        if (exportBytes) void save(exportBytes);
      },
      cancel: () => {
        if (!saving) cancel();
      },
    });
    return () => setEditCommand(null);
  });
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
              onExporterChange={handleExporterChange}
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
