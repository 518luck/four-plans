import SelectField from "../SelectField";
import {
  lazy,
  useMemo,
  type ReactNode,
  useState,
  useEffect,
  type MouseEvent,
} from "react";
import { Download, FileText, Presentation, Sheet } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError, request } from "../api";
import { artifactAddress, type FileResources } from "./resources";
import LazySection from "../LazySection";
import { originalFile, replyFiles, type ChatArtifact } from "./artifacts";
import type { AiChatMessage } from "../../../shared/contracts";
import { loading, ViewerFailure } from "./Viewer";
import "./files.css";
import Panel from "../chatDock/Panel";
import { useDock } from "../chatDock/dock";

const viewers = {
  docx: lazy(() => import("./Word")),
  xlsx: lazy(() => import("./Excel")),
  pptx: lazy(() => import("./Slides")),
  pdf: lazy(() => import("./Pdf")),
};
const icons = {
  docx: FileText,
  xlsx: Sheet,
  pptx: Presentation,
  pdf: FileText,
};

function FilePanelIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
    >
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <path d="M11.5 5.5v5" />
    </svg>
  );
}

export function useChatFiles(
  sessionId: string,
  messages: AiChatMessage[],
  onUnauthorized: () => void,
) {
  const groups = useMemo(
    () => messages.map(replyFiles).filter((group) => group.length),
    [messages],
  );
  const originals = useMemo(
    () =>
      messages.flatMap((m) =>
        (m.attachments ?? []).flatMap(
          (file) => originalFile(sessionId, file) ?? [],
        ),
      ),
    [sessionId, messages],
  );
  const dock = useDock(sessionId);
  const [editor, setEditor] = useState("");
  const editing = !!editor;
  const { layout } = dock.surface;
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
    if (
      !href ||
      !groups.some((files) => files.some((file) => file.url === href))
    )
      return;
    event.preventDefault();
    show(groups.flat().find((f) => f.url === href)!);
  }
  const toggle = groups.length > 0 && (
    <Button
      size="icon-sm"
      variant="ghost"
      disabled={editing}
      aria-label="文件"
      title="打开文件"
      onClick={() => show(groups.at(-1)![0])}
    >
      <FilePanelIcon />
    </Button>
  );
  const panel = (
    resources: FileResources,
    summary?: ReactNode,
    side?: (id: string) => ReactNode,
  ) =>
    (layout.expanded || layout.floats.length > 0) && (
      <Panel
        dock={dock}
        editing={editing}
        renderTab={(tab) => {
          if (tab.kind === "guide") return summary;
          if (tab.kind === "side") return side?.(tab.contentId);
          const active =
            groups.flat().find((file) => file.url === tab.contentId) ??
            originals.find((file) => file.url === tab.contentId);
          if (!active) return <p className="p-3">当前会话中找不到这个文件</p>;
          return (
            <div className="chat-files" aria-label="会话文件">
              <div className="chat-files-head">
                <div className="chat-file-list">
                  {(active.original ? [active] : groups.flat()).map((file) => {
                    const Icon = icons[file.format];
                    return (
                      <Button
                        key={file.url}
                        size="sm"
                        variant="ghost"
                        title={file.name}
                        aria-pressed={active === file}
                        disabled={editing}
                        onClick={() => show(file)}
                      >
                        <Icon />
                        <span className="truncate">{file.name}</span>
                      </Button>
                    );
                  })}
                </div>
                {!editing && (
                  <a
                    className={buttonVariants({
                      variant: "ghost",
                      size: "icon-sm",
                    })}
                    href={active.url}
                    download={active.name}
                    title="下载文件"
                    aria-label="下载文件"
                  >
                    <Download />
                  </a>
                )}
              </div>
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
        }}
      />
    );
  return { onClick, toggle, panel, editing, dock, show };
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
  const [error, setError] = useState("");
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
    setError("");
    try {
      versions(
        await request<{ id: number; replacedAt: string }[]>(url + "/versions"),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const { value: data, failure } = useResource<"chat-artifact">(address);
  useEffect(() => {
    if (failure?.cause instanceof ApiError && failure.cause.status === 401)
      onUnauthorized();
  }, [failure, onUnauthorized]);
  const message = error || failure?.message;
  function cancel() {
    setEditing(false);
    setError("");
    reset((n) => n + 1);
  }
  async function save(exportBytes: () => Promise<ArrayBuffer>) {
    setSaving(true);
    setError("");
    try {
      const bytes = await exportBytes();
      await saveArtifact(address, bytes);
      versions(undefined);
      setSaved(true);
      cancel();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else
        setError(
          cause instanceof ApiError ? cause.message : "未能导出文件，请重试",
        );
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      {!artifact.original &&
        !editing &&
        ["docx", "xlsx"].includes(artifact.format) && (
          <div className="chat-file-versions">
            {revisions === undefined ? (
              <button onClick={() => void loadHistory()}>版本历史</button>
            ) : revisions.length ? (
              <>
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
                {revision && (
                  <a href={selected} download={name}>
                    下载此版本
                  </a>
                )}
              </>
            ) : (
              <span>暂无历史版本</span>
            )}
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
