import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  FileText,
  FileSpreadsheet,
  RotateCw,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  attachmentError,
  fileKind,
  type ChatAttachment,
  type ChatFile,
} from "../../shared/chatAttachments.mts";
import { request } from "./api";
import { cn } from "cn";

type Props =
  | {
      files: ChatFile[];
      onChange: (files: ChatFile[]) => void;
      insertInto: string;
      onInsert: (text: string) => void;
      disabled: boolean;
    }
  | { files: ChatFile[]; pending: true | "failed" | "confirm" | "restore" }
  | { files: ChatFile[]; local: true }
  | { files: ChatAttachment[]; sessionId: string };

function imageSource(
  item: ChatFile | ChatAttachment,
  sessionId: string | undefined,
  page: number,
) {
  if ("path" in item)
    return `/api/chat/sessions/${sessionId}/attachments/${item.path}/pages/${page}`;
  const image = item.images![page - 1];
  return `data:${image.mimeType};base64,${image.data}`;
}

function AttachmentImage({
  src,
  name,
  preview = false,
}: {
  src: string;
  name: string;
  preview?: boolean;
}) {
  const [attempt, setAttempt] = useState<
    "first" | "waiting" | "retry" | "failed"
  >("first");
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    if (attempt !== "waiting") return;
    const timer = window.setTimeout(() => setAttempt("retry"), 600);
    return () => window.clearTimeout(timer);
  }, [attempt]);

  if (attempt === "waiting") return <Spinner aria-label="正在重新加载图片" />;
  if (attempt === "failed")
    return (
      <button
        type="button"
        className={cn(
          "relative z-20 flex items-center justify-center gap-1 rounded-lg bg-popover text-xs text-foreground",
          preview ? "px-4 py-2" : "size-full flex-col",
        )}
        aria-label={`重新加载 ${name}`}
        onClick={() => setAttempt("first")}
      >
        <RotateCw className="size-4" />
        <span className="attachment-reload-label">重新加载</span>
      </button>
    );

  const image = (
    <img
      alt={preview ? name : ""}
      loading={preview ? "eager" : "lazy"}
      className={cn(
        preview &&
          (zoom
            ? "max-w-none cursor-zoom-out"
            : "attachment-preview-fit cursor-zoom-in"),
      )}
      src={src}
      onError={() =>
        setAttempt(
          attempt === "first" && src.startsWith("/") ? "waiting" : "failed",
        )
      }
    />
  );
  if (!preview) return image;
  return (
    <button
      type="button"
      className="block w-max"
      aria-label={zoom ? "适应窗口" : "放大图片"}
      onClick={() => setZoom(!zoom)}
    >
      {image}
    </button>
  );
}

function ImagePreview({
  file,
  sessionId,
  onClose,
}: {
  file: ChatAttachment | ChatFile;
  sessionId?: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const pages = "pages" in file ? file.pages : file.images!.length;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="attachment-preview"
        overlayClassName="attachment-preview-overlay"
        showCloseButton={false}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <DialogTitle className="sr-only">{file.name}</DialogTitle>
        <DialogClose
          aria-label="关闭预览"
          render={
            <Button
              variant="secondary"
              size="icon"
              className="absolute top-3 right-3 rounded-full"
            />
          }
        >
          <X />
        </DialogClose>
        <div
          key={page}
          className="max-h-full max-w-full overflow-auto overscroll-contain"
        >
          <AttachmentImage
            preview
            name={file.name}
            src={imageSource(file, sessionId, page)}
          />
        </div>
        {pages > 1 && (
          <div className="absolute bottom-2 flex items-center gap-2 rounded-full bg-popover px-1 py-0.5">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={page === 1}
              aria-label="上一页"
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </Button>
            <span aria-live="polite">
              {page} / {pages}
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={page === pages}
              aria-label="下一页"
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ChatAttachments(props: Props) {
  const body = useRef<HTMLTextAreaElement>(null);
  const [editor, setEditor] = useState<{ index: number; text: string }>();
  const editable = "onChange" in props;
  const pending = "pending" in props;
  const local = "local" in props;
  const disabled = pending || (editable && props.disabled);
  const sessionId = "sessionId" in props ? props.sessionId : undefined;
  const [preview, setPreview] = useState<number>();
  const media = preview === undefined ? undefined : props.files[preview];
  async function open(index: number) {
    if (pending) return;
    const item = props.files[index];
    const kind = fileKind(item.name);
    if (kind === "image" || kind === "pdf") {
      setPreview(index);
      return;
    }
    if (editable && "text" in item) {
      setEditor({ index, text: item.text });
      return;
    }
    if (local && "text" in item) {
      setEditor({ index, text: item.text });
      return;
    }
    if (editable || local) return;
    try {
      const file = await request<ChatFile>(
        `/api/chat/sessions/${props.sessionId}/attachments/${props.files[index].path}`,
      );
      setEditor({ index, text: file.text });
    } catch (e) {
      toast.add({
        type: "error",
        title: (e as Error).message,
        timeout: 6500,
      });
    }
  }
  const file = editor && props.files[editor.index];
  const canEdit = editable && file && fileKind(file.name) === "text";
  const edited =
    editor && canEdit
      ? props.files.map((item, i) =>
          i === editor.index ? { ...item, text: editor.text } : item,
        )
      : [];
  const validation = attachmentError(edited);
  const inlineText =
    editable && editor
      ? [props.insertInto, editor.text].filter(Boolean).join("\n")
      : "";
  return (
    <>
      <AttachmentGroup className="order-first max-w-full items-start gap-2">
        {props.files.map((item, index) => {
          const draft = "text" in item;
          const kind = fileKind(item.name);
          const pages = draft ? item.images?.length : item.pages;
          const statusLabel =
            "pending" in props
              ? props.pending === true
                ? "发送中…"
                : {
                    failed: "未发送",
                    confirm: "待确认",
                    restore: "已受理",
                  }[props.pending]
              : undefined;
          const compact = props.files.length === 4 && kind !== "text";
          const Icon = kind === "table" ? FileSpreadsheet : FileText;
          const action = editable && kind === "text" ? "编辑" : "查看";
          const name =
            draft && kind === "text" && item.name.startsWith("粘贴文本")
              ? item.text.trimStart().slice(0, 48).split(/\r?\n/)[0]
              : item.name;
          return (
            <Attachment
              key={draft ? index : item.path}
              state={pending && kind !== "image" ? "processing" : "done"}
              size="sm"
              className={cn(
                "flex-nowrap",
                kind === "image"
                  ? "chat-image-tile"
                  : compact
                    ? "min-w-0 w-[154px]"
                    : "w-52",
              )}
            >
              <AttachmentMedia variant={kind === "image" ? "image" : "icon"}>
                {kind === "image" ? (
                  <AttachmentImage
                    key={sessionId}
                    name={item.name}
                    src={imageSource(item, sessionId, 1)}
                  />
                ) : (
                  <Icon aria-hidden="true" />
                )}
                {kind === "image" && statusLabel && (
                  <span
                    className="chat-image-status"
                    role="status"
                    aria-label={`${item.name}：${statusLabel}`}
                  >
                    {"pending" in props && props.pending === true && (
                      <Spinner aria-hidden="true" />
                    )}
                    <span>{statusLabel}</span>
                  </span>
                )}
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle title={item.name}>{name}</AttachmentTitle>
                <AttachmentDescription>
                  {statusLabel ? (
                    statusLabel
                  ) : (
                    <>
                      {kind === "image" && "查看图片"}
                      {kind === "pdf" && `${pages} 页 · PDF`}
                      {kind === "table" && "查看表格"}
                      {kind === "word" && "查看正文"}
                      {kind === "text" &&
                        `${(draft ? Array.from(item.text).length : item.size).toLocaleString()} 字 · ${editable ? "展开编辑" : "查看原文"}`}
                    </>
                  )}
                </AttachmentDescription>
              </AttachmentContent>
              <AttachmentTrigger
                disabled={disabled}
                aria-label={`${action}附件 ${item.name}`}
                onClick={() => void open(index)}
              />
              {editable && (
                <AttachmentActions>
                  <AttachmentAction
                    type="button"
                    disabled={disabled}
                    aria-label={`移除附件 ${item.name}`}
                    onClick={() =>
                      props.onChange(props.files.filter((_, i) => index !== i))
                    }
                  >
                    <X />
                  </AttachmentAction>
                </AttachmentActions>
              )}
            </Attachment>
          );
        })}
      </AttachmentGroup>
      {media && (
        <ImagePreview
          file={media}
          sessionId={sessionId}
          onClose={() => setPreview(undefined)}
        />
      )}
      {editor && file && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setEditor(undefined);
          }}
        >
          <DialogContent
            size="lg"
            className="attachment-editor"
            showCloseButton={false}
            initialFocus={body}
          >
            <DialogTitle className="sr-only">{file.name}</DialogTitle>
            <Textarea
              ref={body}
              aria-label="附件正文"
              readOnly={!canEdit}
              value={editor.text}
              aria-invalid={!!validation}
              onChange={(event) =>
                setEditor({ ...editor, text: event.target.value })
              }
            />
            {validation && (
              <p role="alert" className="px-4 text-destructive">
                {validation}
              </p>
            )}
            <div className="flex items-center justify-end gap-2 px-3 py-2 sm:px-5 sm:py-3">
              {editable && Array.from(inlineText.trim()).length <= 4000 && (
                <Button
                  type="button"
                  variant="ghost"
                  className="mr-auto"
                  disabled={!!validation}
                  onClick={() => {
                    props.onInsert(inlineText);
                    props.onChange(
                      props.files.filter((_, i) => editor.index !== i),
                    );
                    setEditor(undefined);
                  }}
                >
                  放回输入框
                </Button>
              )}
              {canEdit && "text" in file && editor.text !== file.text ? (
                <>
                  <DialogClose render={<Button variant="ghost" />}>
                    取消
                  </DialogClose>
                  <Button
                    type="button"
                    disabled={!!validation}
                    onClick={() => {
                      props.onChange(edited);
                      setEditor(undefined);
                    }}
                  >
                    保存
                  </Button>
                </>
              ) : (
                <DialogClose render={<Button />}>完成</DialogClose>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
