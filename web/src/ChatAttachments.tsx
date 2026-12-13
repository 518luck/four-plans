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
import { Textarea } from "@/components/ui/textarea";
import { FileText, X } from "lucide-react";
import { useState } from "react";
import {
  attachmentError,
  type ChatAttachment,
  type ChatTextFile,
} from "../../shared/chatAttachments.mts";
import { request } from "./api";
import Modal from "./Modal";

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
        <Modal title={file.name} wide onClose={() => setEditor(undefined)}>
          <div className="flex flex-col gap-3 p-5">
            <Textarea
              aria-label="附件正文"
              className="h-[48dvh] resize-none"
              data-autofocus
              readOnly={!editable}
              value={editor.text}
              aria-invalid={!!validation}
              onChange={(event) =>
                setEditor({ ...editor, text: event.target.value })
              }
            />
            {validation && <p role="alert">{validation}</p>}
            {editable && (
              <div className="flex flex-wrap justify-end gap-2">
                {Array.from(inlineText.trim()).length > 4000 ? (
                  <p className="text-sm text-muted-foreground">
                    合并后超过 4,000 字，请保留为附件。
                  </p>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!!validation}
                    onClick={() => {
                      props.onInsert(inlineText);
                      props.onChange(
                        props.files.filter((_, i) => editor.index !== i),
                      );
                      setEditor(undefined);
                    }}
                  >
                    在文本框中显示
                  </Button>
                )}
                <Button
                  type="button"
                  disabled={!!validation}
                  onClick={() => {
                    props.onChange(edited);
                    setEditor(undefined);
                  }}
                >
                  保存修改
                </Button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
