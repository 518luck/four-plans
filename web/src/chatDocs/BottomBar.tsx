// Adapted from Open Artifacts apps/dashboard/src/viewer/doc/DocBottomBar.tsx
// a89357a11cabaf4974f0bd67b1f3d45514dc0b8b, MIT © 2026 Open Artifacts contributors.
// Use OAA's slash commands & URL prompts, Four Plans menus, dictation and /ask.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  SLASH_ITEMS,
  uploadFiles,
  type Editor,
  type SlashItem,
} from "@open-agent-artifacts/editor";
import type { Node } from "@tiptap/pm/model";
import {
  ArrowUp,
  AudioLines,
  CalendarDays,
  Check,
  ChevronDown,
  Ellipsis,
  Heading1,
  Heading2,
  Heading3,
  Image,
  ImagePlus,
  Images,
  Info,
  List,
  ListCollapse,
  ListOrdered,
  ListTodo,
  MessagesCircle,
  Minus,
  Pilcrow,
  Plus,
  Quote,
  Redo2,
  Sigma,
  Square,
  SquareCode,
  Table2,
  Type,
  Undo2,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { CHAT_DOC_MAX_INSTRUCTION } from "../../../shared/chatDocs";
import { errorFields, logger } from "../../../shared/logger.ts";
import { imageTypes } from "../../../shared/chatAttachments.mts";
import ChatMarkdown from "../ChatMarkdown";
import { useChatDictation } from "../useChatDictation";
import { ApiError } from "../api";
import type { Mode } from "./ModeSwitcher";
import { markdownContent } from "./markdown";
import { canSuggestChange, suggestChange } from "./reviewSuggestions";
import {
  applyPreview,
  askDoc,
  extractAskAnchor,
  isBlankPage,
  rewriteIssue,
  truncateLabel,
  type AskAnchor,
} from "./ask";
import "./bottom.css";

type Props = {
  editor: Editor;
  mode: Mode;
  url: string;
  assistant: string;
  onError: (message: string) => void;
  font?: string;
  onFont?: (value: string) => void;
};

function AskBox({
  editor,
  mode,
  assistant,
  url,
  onError,
  anchor,
  close,
}: Props & { anchor: AskAnchor; close: () => void }) {
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState<{ text: string; doc: Node }>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const suggesting = mode === "suggesting";
  const voice = useChatDictation(setDraft, onError, url);
  useEffect(() => () => pending.current?.abort(), []);

  function valid() {
    if (
      !editor.isDestroyed &&
      editor.isEditable &&
      editor.state.doc.eq(anchor.doc)
    )
      return true;
    close();
    onError("文档已更改，请重新选择后再试。");
    return false;
  }

  async function submit() {
    const instruction = draft.trim();
    if (!instruction || pending.current || !valid()) return;
    voice.cancel();
    onError("");
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    let text = "";
    try {
      text = await askDoc(url, anchor, instruction, controller.signal);
      if (controller.signal.aborted || !valid()) return;
      const doc = editor.schema.nodeFromJSON(markdownContent(text));
      if (isBlankPage(doc)) {
        toast.add({
          type: "error",
          title: "模型返回了空白内容，请重新生成。",
          timeout: 6500,
        });
        return;
      }
      if (suggesting) {
        // OA's revision marks track inline text. Preview precisely the text
        // that will be proposed, without block formatting.
        const proposal = doc.textBetween(0, doc.content.size, " ", " ").trim();
        if (!proposal) return onError("建议模式仅支持文字修改。");
        setPreview({ text: proposal, doc });
      } else setPreview({ text, doc });
    } catch (error) {
      if (!controller.signal.aborted) {
        const inputIssue =
          error instanceof Error &&
          (error.message === "请选中文字，或取消选择后修改全文。" ||
            error.message === "内容过长，请选中较短的文字再试。");
        if (!inputIssue && !(error instanceof ApiError))
          logger.warn({
            event: "chat.doc_edit_failed",
            ...errorFields(error, [text, instruction]),
          });
        toast.add({
          type: "error",
          title:
            error instanceof Error ? error.message : "未能生成修改，请重试。",
          timeout: 6500,
        });
      }
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  function accept() {
    if (!preview || !valid()) return;
    if (suggesting) {
      if (
        !suggestChange(editor, anchor.from, anchor.to, preview.text, assistant)
      )
        return onError("请先处理选中文字中的已有建议，或重新选择正文。");
    } else applyPreview(editor, anchor, preview.doc);
    close();
  }

  const voiceLabel = voice.listening ? "停止听写" : "语音听写";
  return (
    <div
      className="doc-ask-box"
      onKeyDown={(event) => {
        if (!event.nativeEvent.isComposing && event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      {anchor.selection && (
        <div className="doc-ask-selection">
          选中文字「{truncateLabel(anchor.selection)}」
        </div>
      )}
      {preview ? (
        <>
          <div
            className="doc-ask-preview"
            role="region"
            aria-label="修改预览"
            tabIndex={0}
          >
            {suggesting ? preview.text : <ChatMarkdown text={preview.text} />}
          </div>
          <div className="doc-ask-choices">
            <span>
              {suggesting
                ? "仅建议修改选中文字"
                : anchor.selection
                  ? "仅替换选中文字"
                  : "替换全文"}
            </span>
            <button type="button" onClick={close}>
              <X />
              拒绝
            </button>
            <button type="button" onClick={accept}>
              <Check />
              {suggesting ? "创建建议" : "接受"}
            </button>
          </div>
        </>
      ) : (
        <div className="doc-ask-input" aria-busy={busy}>
          <textarea
            rows={1}
            autoFocus
            readOnly={busy}
            value={draft}
            maxLength={CHAT_DOC_MAX_INSTRUCTION}
            aria-label="描述要进行的更改"
            placeholder={voice.listening ? "正在听写…" : "描述要进行的更改"}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void submit();
              }
            }}
          />
          {busy ? (
            <>
              <Spinner aria-label="正在生成修改" />
              <button
                type="button"
                aria-label="停止生成"
                title="停止生成"
                onClick={() => pending.current?.abort()}
              >
                <Square fill="currentColor" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                aria-label={voiceLabel}
                title={voiceLabel}
                aria-pressed={voice.listening}
                onClick={() => (voice.listening ? voice.stop() : voice.start())}
              >
                <AudioLines />
              </button>
              {draft.trim() && (
                <button
                  type="button"
                  aria-label="提交修改要求"
                  title="提交修改要求"
                  onClick={submit}
                >
                  <ArrowUp />
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function run(editor: Editor, key: string) {
  // OadEditor registers its URL input here for both image and embed.
  const { slashCommands } = editor.storage as unknown as {
    slashCommands: { ui: Parameters<SlashItem["run"]>[1] };
  };
  SLASH_ITEMS.find((item) => item.key === key)!.run(editor, slashCommands.ui);
}

function ToolMenu({
  editor,
  label,
  icon: Icon,
  items,
  children,
}: {
  editor: Editor;
  label: string;
  icon: LucideIcon;
  items: [string | (() => void), string, LucideIcon][];
  children?: ReactNode;
}) {
  // OAA dismisses URL prompts on blur. Let Base UI finish moving focus
  // out of its menu before opening an input.
  const prompt = useRef<string | null>(null);
  return (
    <DropdownMenu
      modal={false}
      onOpenChangeComplete={(open) => {
        if (open || !prompt.current) return;
        run(editor, prompt.current);
        prompt.current = null;
      }}
    >
      <DropdownMenuTrigger aria-label={label} title={label}>
        <Icon />
        {!children && <ChevronDown className="doc-tool-chevron" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="center"
        sideOffset={8}
        finalFocus={false}
        className="w-max"
      >
        {items.map(([action, text, Glyph]) => (
          <DropdownMenuItem
            key={text}
            onClick={() => {
              if (typeof action === "function") action();
              else if (
                action === "image" ||
                action === "embed" ||
                action === "mathBlock"
              )
                prompt.current = action;
              else run(editor, action);
            }}
          >
            <Glyph />
            {text}
          </DropdownMenuItem>
        ))}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function History({ editor, compact }: { editor: Editor; compact?: boolean }) {
  const Action = compact ? "button" : DropdownMenuItem;
  return (
    <>
      <Action
        title="撤销"
        aria-label="撤销"
        onClick={() => editor.chain().focus().undo().run()}
      >
        <Undo2 />
        {!compact && "撤销"}
      </Action>
      <Action
        title="重做"
        aria-label="重做"
        onClick={() => editor.chain().focus().redo().run()}
      >
        <Redo2 />
        {!compact && "重做"}
      </Action>
    </>
  );
}

function Toolbar(props: Props) {
  const { editor, mode, assistant, onError } = props;
  const fileInput = useRef<HTMLInputElement>(null);
  const [anchor, setAnchor] = useState<AskAnchor | null>(null);
  const close = useCallback(() => {
    setAnchor(null);
    if (!editor.isDestroyed) editor.commands.focus();
  }, [editor]);
  const toggle = useCallback(() => {
    if (anchor) return close();
    const next = extractAskAnchor(editor);
    const issue = rewriteIssue(next);
    if (issue) return onError(issue);
    if (
      mode === "suggesting" &&
      (!next.selection.trim() || !canSuggestChange(editor, next.from, next.to))
    )
      return onError("建议模式下，请在同一段正文中选中尚无修订的文字。");
    setAnchor(next);
  }, [anchor, close, editor, mode, onError]);
  useEffect(() => {
    const dom = editor.view.dom;
    function onShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        toggle();
      }
    }
    dom.addEventListener("keydown", onShortcut);
    return () => dom.removeEventListener("keydown", onShortcut);
  }, [editor, toggle]);

  return (
    <div className="doc-bottom">
      {anchor && <AskBox {...props} anchor={anchor} close={close} />}
      <div className="doc-tools" role="group" aria-label="文档工具">
        {mode === "editing" ? (
          <>
            <button
              type="button"
              aria-label="插入表格"
              title="插入表格"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => run(editor, "table")}
            >
              <Table2 />
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={imageTypes}
              multiple
              hidden
              aria-label="选择本地图片"
              onChange={(event) => {
                const input = event.currentTarget;
                const files = Array.from(input.files ?? []);
                input.value = "";
                if (files.length)
                  uploadFiles(editor, files, editor.state.selection.from);
              }}
            />
            <ToolMenu
              editor={editor}
              label="媒体"
              icon={Images}
              items={[
                [() => fileInput.current?.click(), "上传图片", ImagePlus],
                ["image", "图片链接", Image],
                ["embed", "视频或链接卡片", Video],
              ]}
            />
            <ToolMenu
              editor={editor}
              label="列表"
              icon={List}
              items={[
                ["bulletList", "项目符号列表", List],
                ["orderedList", "编号列表", ListOrdered],
                ["taskList", "核对清单", ListTodo],
                ["details", "折叠列表", ListCollapse],
              ]}
            />
            <ToolMenu
              editor={editor}
              label="插入"
              icon={Plus}
              items={[
                ["blockquote", "引用", Quote],
                ["codeBlock", "代码块", SquareCode],
                ["horizontalRule", "分隔线", Minus],
                [
                  () =>
                    editor
                      .chain()
                      .focus()
                      .insertContent(
                        new Date().toLocaleDateString("zh-CN", {
                          dateStyle: "long",
                        }),
                      )
                      .run(),
                  "今天的日期",
                  CalendarDays,
                ],
                ["callout", "提示框", Info],
                ["mathBlock", "公式", Sigma],
              ]}
            />
            <ToolMenu
              editor={editor}
              label="更多工具"
              icon={Ellipsis}
              items={[
                ["paragraph", "正文", Pilcrow],
                ["h1", "一级标题", Heading1],
                ["h2", "二级标题", Heading2],
                ["h3", "三级标题", Heading3],
              ]}
            >
              <DropdownMenuSeparator />
              {props.onFont && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Type />
                    文档字体
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={props.font}
                      onValueChange={props.onFont}
                    >
                      <DropdownMenuRadioItem value="sans">
                        无衬线
                      </DropdownMenuRadioItem>
                      <DropdownMenuRadioItem
                        value="serif"
                        className="font-serif"
                      >
                        衬线
                      </DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="mono" className="font-mono">
                        等宽
                      </DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <History editor={editor} />
            </ToolMenu>
          </>
        ) : (
          <History editor={editor} compact />
        )}
        <button
          type="button"
          className="doc-ask-toggle"
          aria-expanded={!!anchor}
          title={`询问 ${assistant} (Ctrl/⌘ J)`}
          aria-keyshortcuts="Control+j Meta+j"
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle}
        >
          <MessagesCircle />
          <span>询问 {assistant}</span>
        </button>
      </div>
    </div>
  );
}

export default function BottomBar(props: Props) {
  if (props.mode === "viewing") return null;
  return <Toolbar key={props.url + props.mode} {...props} />;
}
