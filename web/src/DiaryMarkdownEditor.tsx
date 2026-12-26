import { markdown as markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { Crepe } from "@milkdown/crepe";
import {
  editorViewCtx,
  editorViewOptionsCtx,
  remarkCtx,
  remarkStringifyOptionsCtx,
} from "@milkdown/kit/core";
import { blockPlugin } from "@milkdown/kit/plugin/block";
import { listenerConfigCtx } from "@milkdown/kit/plugin/listener";
import { Selection } from "@milkdown/kit/prose/state";
import type { MarkdownNode } from "@milkdown/kit/transformer";
import { setMarkdown } from "@milkdown/kit/utils";
import { basicSetup } from "codemirror";
import { FileCode, FileText } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { errorFields, logger } from "../../shared/logger";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { diaryCodeBlockView } from "./diaryCodeBlockView";
import { configureDiaryMarkdown } from "./diaryMarkdownHtml";
import {
  hasJoinedDiaryReference,
  readDiaryMarkdownPaste,
} from "./diaryMarkdownPaste";
import { renderDiaryMermaidPreview } from "./diaryMermaidPreview";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";

const diaryViewModes = [
  { value: "rich-text", label: "可视化编辑", Icon: FileText },
  { value: "source", label: "Markdown 源码", Icon: FileCode },
] as const;

type ViewMode = (typeof diaryViewModes)[number]["value"];
type RichStatus = "loading" | "ready" | "error";

const sourceReadOnly = new Compartment();
const sourceHighlight = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: [tags.processingInstruction, tags.comment, tags.punctuation],
      color: "var(--muted)",
    },
    {
      tag: [tags.heading, tags.tagName, tags.attributeName],
      color: "var(--accent)",
    },
    { tag: tags.link, color: "var(--accent)", textDecoration: "underline" },
    { tag: [tags.url, tags.monospace], color: "var(--secondary)" },
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
  ]),
);
const sourcePermissions = (readOnly: boolean) => [
  EditorState.readOnly.of(readOnly),
  EditorView.editable.of(!readOnly),
];

function scrollToDiaryAnchor(editor: HTMLElement, fragment: string) {
  if (!fragment) return;
  let id = fragment;
  try {
    id = decodeURIComponent(fragment);
  } catch {
    // A literal percent sign can also be part of a heading ID.
  }

  const heading = editor.querySelector(`#${CSS.escape(id)}`);
  const scrollArea = editor.closest<HTMLElement>(".diary-markdown-content");
  if (!heading || !scrollArea) return;
  scrollArea.scrollTop +=
    heading.getBoundingClientRect().top -
    scrollArea.getBoundingClientRect().top;
}

// Crepe 关闭语言选择器时立即卸载列表。仅在打开期间观察这个容器，
// 让已移除的列表以不可交互状态完成容器的收起过渡。
function animateLanguageMenu(picker: Element) {
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      const list = change.removedNodes[0];
      if (!(list instanceof HTMLElement) || list.inert) continue;
      observer.disconnect();
      list.inert = true;
      picker.append(list);
      const animations = picker.getAnimations();
      void Promise.allSettled(
        animations.map((animation) => animation.finished),
      ).then(() => list.remove());
    }
  });
  observer.observe(picker, { childList: true });
}

function handleEditorKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
  // 斜杠菜单会在 window 的捕获阶段先处理 Escape。
  if (event.defaultPrevented) {
    event.stopPropagation();
    return;
  }
  const trigger = event.currentTarget.querySelector<HTMLButtonElement>(
    '.language-button[data-expanded="true"]',
  );
  if (trigger) {
    event.preventDefault();
    event.stopPropagation();
    trigger.click();
    trigger.focus({ preventScroll: true });
  }
}

function handleDiaryEditorClick(event: MouseEvent<HTMLDivElement>) {
  const { target } = event;
  if (!(target instanceof Element)) return;
  const language = target.closest('.language-button[data-expanded="false"]');
  if (language?.nextElementSibling) {
    animateLanguageMenu(language.nextElementSibling);
    return;
  }
  if (target.closest("button.preview-toggle-button")) {
    // The editor's preview button sits inside the diary form.
    event.preventDefault();
    return;
  }
  const link = target.closest<HTMLAnchorElement>("a[href]");
  const href = link?.getAttribute("href");
  if (!link || !href) return;
  if (href.startsWith("#")) {
    event.preventDefault();
    scrollToDiaryAnchor(event.currentTarget, href.slice(1));
    return;
  }
  if (
    !(target instanceof HTMLImageElement) &&
    !(target === link && link.querySelector("img"))
  ) {
    return;
  }

  // The editable image view consumes native link activation.
  event.preventDefault();
  window.open(link.href, "_blank", "noopener,noreferrer");
}

function DiaryViewModeToggle({
  value,
  onChange,
  disabled,
  dialog,
  label,
}: {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
  disabled: boolean;
  dialog: HTMLElement | null;
  label: string;
}) {
  return (
    <TooltipProvider delay={100}>
      <ToggleGroup
        aria-label={`${label}编辑模式`}
        className="diary-markdown-toolbar"
        value={[value]}
        onValueChange={([mode]) => {
          if (mode === "rich-text" || mode === "source") onChange(mode);
        }}
        disabled={disabled}
        size="sm"
        spacing={0}
      >
        {diaryViewModes.map(({ value, label, Icon }) => (
          <Tooltip key={value}>
            <TooltipTrigger
              render={
                <ToggleGroupItem type="button" value={value} aria-label={label}>
                  <Icon aria-hidden="true" />
                </ToggleGroupItem>
              }
            />
            <TooltipContent container={dialog}>{label}</TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>
    </TooltipProvider>
  );
}

type Props = {
  markdown: string;
  readOnly: boolean;
  dialog: HTMLElement | null;
  toolbarContainer?: HTMLElement | null;
  hideBlockHandle?: boolean;
  onChange: (markdown: string) => void;
  onInitialized?: () => void;
  label?: string;
  placeholder?: string;
  placeholderMode?: "doc" | "block";
};

export default function DiaryMarkdownEditor({
  markdown,
  readOnly,
  dialog,
  toolbarContainer,
  hideBlockHandle = false,
  onInitialized,
  onChange,
  label = "日记",
  placeholder = "写下这篇日记…",
  placeholderMode = "block",
}: Props) {
  const richRoot = useRef<HTMLDivElement>(null);
  const sourceRoot = useRef<HTMLDivElement>(null);
  const richEditor = useRef<Crepe | null>(null);
  const sourceEditor = useRef<EditorView | null>(null);
  const draft = useRef(markdown);
  const activeMode = useRef<ViewMode>("rich-text");
  const [mode, setMode] = useState<ViewMode>("rich-text");
  const [richStatus, setRichStatus] = useState<RichStatus>("loading");
  const [conversionError, setConversionError] = useState(false);
  const [pasteWithJoinedReference, setPasteWithJoinedReference] = useState<
    string | null
  >(null);

  const publishDraft = useCallback(
    (value: string) => {
      if (value === draft.current) return;
      draft.current = value;
      setPasteWithJoinedReference((pasted) =>
        pasted && value.includes(pasted) ? pasted : null,
      );
      onChange(value);
    },
    [onChange],
  );

  useEffect(() => {
    if (!richRoot.current || !sourceRoot.current) return;
    draft.current = markdown;

    // Use a separate mount so a pending creation cannot affect the next editor.
    const mount = document.createElement("div");
    richRoot.current.append(mount);
    const crepe = new Crepe({
      root: mount,
      defaultValue: markdown,
      preserveSource: true,
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: {
          renderPreview: renderDiaryMermaidPreview,
        },
        [Crepe.Feature.Placeholder]: {
          text: placeholder,
          mode: placeholderMode,
        },
      },
    });
    crepe.editor.use(diaryCodeBlockView);
    const source = new EditorView({
      parent: sourceRoot.current,
      doc: markdown,
      extensions: [
        basicSetup,
        markdownLanguage(),
        sourceHighlight,
        EditorState.lineSeparator.of(markdown.includes("\r\n") ? "\r\n" : "\n"),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          "aria-label": `${label} Markdown 源码`,
        }),
        sourceReadOnly.of(sourcePermissions(false)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && activeMode.current === "source") {
            publishDraft(update.state.sliceDoc());
          }
        }),
      ],
    });
    sourceEditor.current = source;

    crepe.editor.config((ctx) => {
      ctx.set(listenerConfigCtx, { debounce: 0 });
      ctx.update(editorViewOptionsCtx, (options) => ({
        ...options,
        attributes: {
          role: "textbox",
          "aria-label": `${label}正文`,
          "aria-multiline": "true",
        },
      }));
      ctx.update(
        remarkStringifyOptionsCtx,
        (options) =>
          ({
            ...options,
            bullet: "-",
            bulletOther: "+",
            listItemIndent: "one",
          }) as const,
      );
    });
    let disposed = false;
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, value) => {
        if (!disposed && activeMode.current === "rich-text")
          publishDraft(value);
      });
    });

    const creation = configureDiaryMarkdown(crepe.editor)
      .then(async () => {
        // 无侧边留白时手柄会被裁掉，跳过滚动定位，保留独立的斜杠菜单。
        if (hideBlockHandle) await crepe.editor.remove(blockPlugin);
        if (!disposed) return crepe.create();
      })
      .then(() => {
        if (disposed) return;
        richEditor.current = crepe;
        setRichStatus("ready");
      })
      .catch((error: unknown) => {
        if (disposed) return;
        logger.error({
          event: "diary.editor_load_failed",
          ...errorFields(error, [draft.current]),
        });
        setRichStatus("error");
      });

    return () => {
      disposed = true;
      richEditor.current = null;
      sourceEditor.current = null;
      source.destroy();
      mount.remove();
      void creation
        .then(() => crepe.destroy())
        .catch((error) => {
          logger.error({
            event: "diary.editor_destroy_failed",
            ...errorFields(error, [draft.current]),
          });
        });
    };
  }, [
    hideBlockHandle,
    label,
    markdown,
    placeholder,
    placeholderMode,
    publishDraft,
  ]);

  useEffect(() => {
    // On failure the source editor is still available.
    if (richStatus !== "loading") onInitialized?.();
  }, [richStatus, onInitialized]);

  useEffect(() => {
    sourceEditor.current?.dispatch({
      effects: sourceReadOnly.reconfigure(sourcePermissions(readOnly)),
    });
    richEditor.current?.setReadonly(readOnly);
  }, [readOnly, richStatus]);

  useEffect(() => {
    if (readOnly) return;
    const frame = requestAnimationFrame(() => {
      // 正文可能比表单晚加载，保留用户已聚焦的输入框或已展开的选择器。
      if (
        dialog?.querySelector(
          'input:focus, textarea:focus, [aria-haspopup][aria-expanded="true"]',
        )
      )
        return;
      if (mode === "source") {
        sourceEditor.current?.requestMeasure();
        sourceEditor.current?.focus();
      } else if (richStatus === "ready") {
        richRoot.current
          ?.querySelector<HTMLElement>("[role=textbox]")
          ?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [dialog, mode, readOnly, richStatus]);

  function pasteDiary(event: ClipboardEvent<HTMLDivElement>) {
    const crepe = richEditor.current;
    if (!crepe || readOnly) return;
    const inSource = activeMode.current === "source";
    const markdown = inSource
      ? event.clipboardData.getData("text/plain")
      : readDiaryMarkdownPaste(event.clipboardData);
    if (!markdown) return;

    const joinedReference = hasJoinedDiaryReference(markdown, (value) =>
      crepe.editor.action(
        (ctx) => ctx.get(remarkCtx).parse(value) as MarkdownNode,
      ),
    );
    if (inSource) {
      setPasteWithJoinedReference(joinedReference ? markdown : null);
      return;
    }

    const replaced = crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { doc, selection } = view.state;
      if (!view.editable || view.composing) return false;
      const blank =
        doc.childCount === 1 &&
        doc.firstChild?.type.name === "paragraph" &&
        doc.firstChild.content.size === 0;
      const entireDocument =
        !selection.empty &&
        selection.from <= Selection.atStart(doc).from &&
        selection.to >= Selection.atEnd(doc).to;
      if (!blank && !entireDocument) return false;

      // Keep the clipboard as the source for a whole-note import. Crepe's
      // regular paste path would serialize the pasted document from scratch.
      if (!setMarkdown(markdown, { origin: "paste" })(ctx)) return false;
      view.dispatch(
        view.state.tr.setSelection(Selection.atEnd(view.state.doc)),
      );
      return true;
    });
    if (!replaced) return;
    event.preventDefault();
    publishDraft(markdown);
    setPasteWithJoinedReference(joinedReference ? markdown : null);
  }

  function changeMode(nextMode: ViewMode) {
    const source = sourceEditor.current;
    const crepe = richEditor.current;
    if (nextMode === mode || readOnly || !source) return;

    if (nextMode === "source") {
      if (source.state.sliceDoc() !== draft.current) {
        source.dispatch({
          changes: {
            from: 0,
            to: source.state.doc.length,
            insert: draft.current,
          },
          annotations: Transaction.addToHistory.of(false),
        });
      }
    } else {
      if (!crepe) {
        if (richStatus === "error") setConversionError(true);
        return;
      }
      try {
        if (crepe.getMarkdown() !== draft.current) {
          crepe.setMarkdown(draft.current, { origin: "source" });
        }
      } catch (error) {
        logger.error({
          event: "diary.editor_conversion_failed",
          ...errorFields(error, [draft.current]),
        });
        setConversionError(true);
        return;
      }
    }

    setConversionError(false);
    activeMode.current = nextMode;
    setMode(nextMode);
  }

  const toolbar = (
    <DiaryViewModeToggle
      value={mode}
      onChange={changeMode}
      disabled={readOnly}
      dialog={dialog}
      label={label}
    />
  );

  return (
    <div className="diary-markdown-editor">
      {toolbarContainer ? createPortal(toolbar, toolbarContainer) : toolbar}
      <div className="diary-markdown-content">
        {pasteWithJoinedReference && (
          <p className="diary-markdown-fallback" role="status">
            粘贴的引用定义紧接着列表，缺少空行，相关链接和图片可能显示成文字。
          </p>
        )}
        {mode === "rich-text" && richStatus === "loading" && (
          <p className="diary-markdown-fallback" role="status">
            正在打开编辑器…
          </p>
        )}
        {richStatus === "error" && mode === "rich-text" && (
          <p className="diary-markdown-fallback" role="status">
            暂时无法加载可视化编辑器。可以切换到 Markdown 源码继续编辑。
          </p>
        )}
        {conversionError && (
          <p className="diary-markdown-fallback" role="status">
            暂时无法切换到可视化编辑。源码仍可以查看和修改。
          </p>
        )}
        <div
          ref={richRoot}
          className="diary-markdown-body"
          hidden={mode !== "rich-text"}
          onClickCapture={handleDiaryEditorClick}
          onKeyDownCapture={handleEditorKeyDown}
          onPasteCapture={pasteDiary}
        />
        <div
          ref={sourceRoot}
          className="diary-markdown-source"
          hidden={mode !== "source"}
          onPasteCapture={pasteDiary}
        />
      </div>
    </div>
  );
}
