import { ChatAttachments } from "./ChatAttachments";
import {
  attachmentError,
  attachLongPaste,
  maxAttachments,
  fileTypes,
  type ChatFile,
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
import { Maximize2, Minimize2, Plus, Paperclip } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { importChatFile } from "./chatFileImport";
import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useChatRoleMention, type ChatRoleMention } from "./useChatRoleMention";
import type { useChatDictation } from "./useChatDictation";

interface Props {
  ref: RefObject<HTMLTextAreaElement | null>;
  id?: string;
  inert?: boolean;
  expandable?: boolean;
  label: string;
  describedBy?: string;
  placeholder: string;
  value: string;
  files: ChatFile[];
  onFiles: (files: ChatFile[]) => void;
  onError: (error: string) => void;
  readOnly: boolean;
  disabled?: boolean;
  onChange: (text: string) => void;
  dictation: ReturnType<typeof useChatDictation>;
  menu?: ReactNode;
  roleMention?: ChatRoleMention;
  children: ReactNode;
}

export function ChatMessageInput({
  ref,
  id,
  inert,
  expandable = false,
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
  roleMention,
  children,
}: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const mention = useChatRoleMention(
    ref,
    value,
    onChange,
    readOnly || disabled || reading || dictation.listening
      ? undefined
      : roleMention,
  );
  const [layout, setLayout] = useState<"inline" | "stacked" | "expanded">(
    "inline",
  );
  const expanded = layout === "expanded";
  const toggleLabel = expanded ? "收起输入框" : "放大输入框";
  const hasText = !!value;
  useLayoutEffect(() => {
    if (!expandable) return;
    if (!hasText) {
      setLayout("inline");
      return;
    }
    // Keep the toolbar below the draft until cleared. Moving it frees up
    // enough width to fit a wrapped line, which would otherwise toggle back.
    const input = ref.current;
    if (!input || layout !== "inline") return;
    const observer = new ResizeObserver(([entry]) => {
      if (
        entry.contentRect.height >
        parseFloat(getComputedStyle(input).lineHeight)
      )
        setLayout("stacked");
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [expandable, hasText, layout, ref]);

  function updateFiles(next: ChatFile[]) {
    const error = attachmentError(next);
    onError(error);
    if (!error) onFiles(next);
  }
  async function addFiles(selected: File[]) {
    if (!selected.length || reading || disabled || readOnly) return;
    if (selected.length + files.length > maxAttachments)
      return onError("每条消息最多添加 4 个附件");
    setReading(true);
    onError("");
    try {
      const next = [...files];
      for (const file of selected) {
        next.push(await importChatFile(file));
        if (!picker.current) return;
        const error = attachmentError(next);
        if (error) return onError(error);
      }
      onFiles(next);
    } catch (error) {
      if (picker.current) onError((error as Error).message);
    } finally {
      setReading(false);
    }
  }
  return (
    <InputGroup
      className="chat-controls"
      data-layout={hasText ? layout : "inline"}
      id={id}
      inert={inert}
      aria-busy={reading}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          event.dataTransfer.dropEffect =
            disabled || readOnly || reading ? "none" : "copy";
        }
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        void addFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <input
        hidden
        ref={picker}
        type="file"
        multiple
        accept={fileTypes}
        aria-label="选择图片或文件"
        onChange={(event) => {
          void addFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      {!!files.length && (
        <ChatAttachments
          files={files}
          onChange={updateFiles}
          disabled={disabled || reading}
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
                disabled={disabled || reading}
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
                添加图片或文件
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
          </DropdownMenuContent>
        </DropdownMenu>
      </InputGroupAddon>
      {mention.popup}
      <InputGroupTextarea
        {...mention.props}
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
          if (disabled || readOnly || reading) return;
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
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          mention.onKeyDown(event);
          if (event.defaultPrevented || event.key !== "Enter" || event.shiftKey)
            return;
          event.preventDefault();
          if (!reading) event.currentTarget.form?.requestSubmit();
        }}
      />
      {hasText && layout !== "inline" && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="chat-tool chat-expand"
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-expanded={expanded}
          onClick={() => {
            setLayout(expanded ? "stacked" : "expanded");
            ref.current?.focus({ preventScroll: true });
          }}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
      )}
      <InputGroupAddon align="inline-end">
        {reading ? <Spinner aria-label="正在处理附件" /> : children}
      </InputGroupAddon>
    </InputGroup>
  );
}
