import { ChatAttachments } from "./ChatAttachments";
import {
  attachmentError,
  attachLongPaste,
  maxAttachmentBytes,
  textFileTypes,
  type ChatTextFile,
} from "../../shared/chatAttachments.mts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Plus, Paperclip } from "lucide-react";
import { useRef, type ReactNode, type RefObject } from "react";
import { chatScenes } from "./aiChatScenes";
import type { useChatDictation } from "./useChatDictation";

interface Props {
  ref: RefObject<HTMLTextAreaElement | null>;
  id?: string;
  inert?: boolean;
  label: string;
  describedBy?: string;
  placeholder: string;
  value: string;
  files: ChatTextFile[];
  onFiles: (files: ChatTextFile[]) => void;
  onError: (error: string) => void;
  readOnly: boolean;
  disabled?: boolean;
  onChange: (text: string) => void;
  dictation: ReturnType<typeof useChatDictation>;
  menu?: ReactNode;
  children: ReactNode;
}

export function ChatMessageInput({
  ref,
  id,
  inert,
  label,
  describedBy,
  placeholder,
  value,
  files,
  onFiles,
  onError,
  readOnly,
  disabled = readOnly,
  onChange,
  dictation,
  menu,
  children,
}: Props) {
  const picker = useRef<HTMLInputElement>(null);
  function updateFiles(next: ChatTextFile[]) {
    const error = attachmentError(next);
    onError(error);
    if (!error) onFiles(next);
  }
  async function addFiles(selected: File[]) {
    if (!selected.length) return;
    if (selected.reduce((sum, file) => sum + file.size, 0) > maxAttachmentBytes)
      return onError("每条消息的文本附件合计不能超过 512 KB");
    try {
      const incoming = await Promise.all(
        selected.map(async (file) => ({
          name: file.name,
          text: new TextDecoder("utf-8", { fatal: true }).decode(
            await file.arrayBuffer(),
          ),
        })),
      );
      updateFiles([...files, ...incoming]);
    } catch {
      onError("无法读取附件，请选择 UTF-8 文本文件");
    }
  }
  return (
    <InputGroup className="chat-controls" id={id} inert={inert}>
      <input
        hidden
        ref={picker}
        type="file"
        multiple
        accept={textFileTypes}
        aria-label="选择文本附件"
        onChange={(event) => {
          void addFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      {!!files.length && (
        <ChatAttachments
          files={files}
          onChange={updateFiles}
          disabled={disabled}
          insertInto={value}
          onInsert={onChange}
        />
      )}
      <InputGroupAddon align="inline-start">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="chat-tool"
                aria-label="更多输入选项"
                title="更多输入选项"
                disabled={disabled}
              />
            }
          >
            <Plus aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            className="w-max max-w-[calc(100vw-1.5rem)]"
          >
            <DropdownMenuGroup>
              <DropdownMenuItem
                disabled={dictation.listening}
                onClick={() => picker.current?.click()}
              >
                <Paperclip />
                添加文本附件
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {menu}
            <DropdownMenuGroup>
              <DropdownMenuLabel>语音听写</DropdownMenuLabel>
              {dictation.listening ? (
                <DropdownMenuItem onClick={dictation.stop}>
                  结束听写
                </DropdownMenuItem>
              ) : (
                <>
                  <DropdownMenuItem onClick={() => dictation.start("zh-CN")}>
                    中文听写
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => dictation.start("en-US")}>
                    英文听写
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>快捷提问</DropdownMenuLabel>
              {chatScenes.map(({ title, prompt }) => (
                <DropdownMenuItem
                  key={title}
                  disabled={dictation.listening}
                  onClick={() => {
                    onChange(value ? value + "\n" + prompt : prompt);
                    requestAnimationFrame(() =>
                      ref.current?.focus({ preventScroll: true }),
                    );
                  }}
                >
                  {title}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </InputGroupAddon>
      <InputGroupTextarea
        ref={ref}
        rows={1}
        enterKeyHint="send"
        aria-label={label}
        aria-describedby={describedBy}
        placeholder={placeholder}
        value={value}
        readOnly={readOnly}
        onChange={(event) => onChange(event.target.value)}
        onPaste={(event) => {
          if (disabled || readOnly) return;
          const clipboard = event.clipboardData;
          if (clipboard.files.length) {
            event.preventDefault();
            void addFiles(Array.from(clipboard.files));
            return;
          }
          const text = clipboard.getData("text/plain");
          if (!attachLongPaste(text)) return;
          event.preventDefault();
          let i = 1;
          while (files.some((file) => file.name === `粘贴文本 ${i}.txt`)) i++;
          updateFiles([...files, { name: `粘贴文本 ${i}.txt`, text }]);
        }}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          )
            return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <InputGroupAddon align="inline-end">{children}</InputGroupAddon>
    </InputGroup>
  );
}
