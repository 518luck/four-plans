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
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FileText, X } from "lucide-react";
import { useRef, useState } from "react";
import {
  attachmentError,
  type ChatAttachment,
  type ChatTextFile,
} from "../../shared/chatAttachments.mts";
import { request } from "./api";

type Props =
  | {
      files: ChatTextFile[];
      onChange: (files: ChatTextFile[]) => void;
      insertInto: string;
      onInsert: (text: string) => void;
      disabled: boolean;
    }
  | { files: ChatAttachment[]; sessionId: string };

export function ChatAttachments(props: Props) {
  const body = useRef<HTMLTextAreaElement>(null);
  const [editor, setEditor] = useState<{ index: number; text: string }>();
  const [error, setError] = useState("");
  const editable = "onChange" in props;
  const disabled = editable && props.disabled;
  async function open(index: number) {
    setError("");
    if (editable) {
      setEditor({ index, text: props.files[index].text });
      return;
    }
    try {
      const file = await request<ChatTextFile>(
        `/api/chat/sessions/${props.sessionId}/attachments/${props.files[index].path}`,
      );
      setEditor({ index, text: file.text });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const file = editor && props.files[editor.index];
  const edited =
    editor && editable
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
      <AttachmentGroup className="order-first max-w-full gap-2">
        {props.files.map((item, index) => {
          const draft = "text" in item;
          const name =
            draft && item.name.startsWith("粘贴文本")
              ? item.text.trimStart().slice(0, 48).split(/\r?\n/)[0]
              : item.name;
          return (
            <Attachment
              key={draft ? index : item.path}
              size="sm"
              className="w-52 flex-nowrap"
            >
              <AttachmentMedia>
                <FileText aria-hidden="true" />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle title={item.name}>{name}</AttachmentTitle>
                <AttachmentDescription>
                  {(draft
                    ? Array.from(item.text).length
                    : item.size
                  ).toLocaleString()}{" "}
                  字 · {draft ? "展开编辑" : "查看原文"}
                </AttachmentDescription>
              </AttachmentContent>
              <AttachmentTrigger
                disabled={disabled}
                aria-label={`${draft ? "编辑" : "查看"}附件 ${item.name}`}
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
      {error && <p role="alert">{error}</p>}
      {editor && file && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setEditor(undefined);
          }}
        >
          <DialogContent
            className="attachment-editor"
            showCloseButton={false}
            initialFocus={body}
          >
            <DialogTitle className="sr-only">{file.name}</DialogTitle>
            <Textarea
              ref={body}
              aria-label="附件正文"
              readOnly={!editable}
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
              {editable && "text" in file && editor.text !== file.text ? (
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
