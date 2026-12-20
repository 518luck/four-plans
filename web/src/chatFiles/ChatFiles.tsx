import {
  lazy,
  useMemo,
  useRef,
  useState,
  useEffect,
  type MouseEvent,
} from "react";
import {
  Download,
  FileText,
  Maximize2,
  Minimize2,
  Presentation,
  Sheet,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError } from "../api";
import LazySection from "../LazySection";
import {
  loadArtifact,
  replyFiles,
  saveArtifact,
  type ArtifactFile,
  type ChatArtifact,
} from "./artifacts";
import type { AiChatMessage } from "../../../shared/contracts";
import { loading, ViewerFailure } from "./Viewer";
import "./files.css";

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
  messages: AiChatMessage[],
  onUnauthorized: () => void,
) {
  const groups = useMemo(
    () => messages.map(replyFiles).filter((group) => group.length),
    [messages],
  );
  const [url, select] = useState("");
  const [editing, setEditing] = useState(false);
  const group = groups.find((files) => files.some((file) => file.url === url));
  const active = group?.find((file) => file.url === url);
  const [expanded, expand] = useState(false);
  const tab = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const list = tab.current?.parentElement;
    if (list) {
      const observer = new ResizeObserver(() =>
        tab.current?.scrollIntoView({ block: "nearest", inline: "nearest" }),
      );
      observer.observe(list);
      return () => observer.disconnect();
    }
    if (!active) {
      select("");
      expand(false);
      setEditing(false);
    }
  }, [active?.url]);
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
    if (!editing) select(href);
  }
  const toggle = groups.length > 0 && (
    <Button
      size="icon-sm"
      variant="ghost"
      disabled={editing}
      aria-label="文件"
      title={active ? "收起文件" : "打开文件"}
      aria-expanded={!!active}
      onClick={() => select(active ? "" : groups.at(-1)![0].url)}
    >
      <FilePanelIcon />
    </Button>
  );
  const panel = active && group && (
    <aside
      className="chat-files"
      data-expanded={expanded}
      aria-label="会话文件"
    >
      <div className="chat-files-head">
        <div className="chat-file-list">
          {group.map((file) => {
            const Icon = icons[file.format];
            return (
              <Button
                key={file.url}
                size="sm"
                variant="ghost"
                ref={file === active ? tab : undefined}
                title={file.name}
                aria-pressed={file === active}
                disabled={editing && file !== active}
                onClick={() => select(file.url)}
              >
                <Icon />
                <span className="truncate">{file.name}</span>
              </Button>
            );
          })}
        </div>
        {!editing && (
          <a
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            href={url}
            download={active.name}
            title="下载文件"
            aria-label="下载文件"
          >
            <Download />
          </a>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className="chat-file-expand"
          aria-label={expanded ? "还原文件面板" : "放大文件面板"}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={editing}
          aria-label="收起文件"
          title="收起文件"
          onClick={() => select("")}
        >
          <FilePanelIcon />
        </Button>
      </div>
      <FileContent
        key={url}
        artifact={active}
        editing={editing}
        setEditing={setEditing}
        onUnauthorized={onUnauthorized}
      />
    </aside>
  );
  return { onClick, toggle, panel, editing };
}

function FileContent({
  artifact,
  editing,
  setEditing,
  onUnauthorized,
}: {
  artifact: ChatArtifact;
  editing: boolean;
  setEditing: (editing: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [file, setFile] = useState<ArtifactFile>();
  const [copy, setCopy] = useState<string>();
  const [error, setError] = useState("");
  const [version, reset] = useState(0);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const Viewer = viewers[artifact.format];
  const { url, name } = artifact;
  useEffect(
    () => () => {
      if (copy) URL.revokeObjectURL(copy);
    },
    [copy],
  );
  useEffect(() => {
    if (file) return;
    const controller = new AbortController();
    loadArtifact(url, controller.signal).then(setFile, (cause) => {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError(cause.message);
    });
    return () => controller.abort();
  }, [url, onUnauthorized, file]);
  function cancel() {
    if (copy) {
      setCopy(undefined);
      setFile(undefined);
    }
    setEditing(false);
    setError("");
    reset((n) => n + 1);
  }
  async function save(exportBytes: () => Promise<ArrayBuffer>) {
    if (!file || saving) return;
    setSaving(true);
    setError("");
    let bytes: ArrayBuffer | undefined;
    try {
      bytes = await exportBytes();
      setFile(await saveArtifact(url, bytes, file.etag));
      setSaved(true);
      cancel();
    } catch (cause) {
      if (
        bytes &&
        cause instanceof ApiError &&
        (cause.status === 412 || cause.status === 428)
      )
        setCopy(URL.createObjectURL(new Blob([bytes])));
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
      {error && (
        <p role="alert" className="p-3 text-sm text-destructive">
          {error}{" "}
          {copy && (
            <a className="underline" href={copy} download={name}>
              下载本次提交的副本
            </a>
          )}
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
        {file ? (
          <LazySection
            key={version}
            fallback={loading}
            failure={<ViewerFailure cancel={editing ? cancel : undefined} />}
          >
            <Viewer
              name={name}
              data={file.data}
              editing={editing}
              edit={() => {
                setSaved(false);
                setEditing(true);
              }}
              cancel={cancel}
              save={save}
            />
          </LazySection>
        ) : (
          !error && loading
        )}
      </div>
    </>
  );
}
