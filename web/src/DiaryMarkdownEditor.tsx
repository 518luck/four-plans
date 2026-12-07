import { useEffect } from "react";
import {
  DiffSourceToggleWrapper,
  MDXEditor,
  codeBlockPlugin,
  codeMirrorPlugin,
  diffSourcePlugin,
  headingsPlugin,
  linkPlugin,
  listsPlugin,
  markdownShortcutPlugin,
  quotePlugin,
  tablePlugin,
  thematicBreakPlugin,
  toolbarPlugin,
} from "@mdxeditor/editor";
import "@mdxeditor/editor/style.css";

const translations: Record<string, string> = {
  "contentArea.editableMarkdown": "日记正文",
  "toolbar.richText": "可视化编辑",
  "toolbar.source": "Markdown 源码",
};

const plugins = [
  headingsPlugin(),
  listsPlugin(),
  quotePlugin(),
  linkPlugin(),
  tablePlugin(),
  thematicBreakPlugin(),
  codeBlockPlugin(),
  codeMirrorPlugin({ codeBlockLanguages: { "": "纯文本" } }),
  markdownShortcutPlugin(),
  diffSourcePlugin(),
  toolbarPlugin({
    toolbarClassName: "diary-markdown-toolbar",
    toolbarContents: () => (
      <DiffSourceToggleWrapper options={["rich-text", "source"]}>
        <span>行首输入 # 后按空格，即可创建标题</span>
      </DiffSourceToggleWrapper>
    ),
  }),
];

type Props = {
  markdown: string;
  readOnly: boolean;
  dialog: HTMLDialogElement | null;
  onChange: (markdown: string) => void;
};

export default function DiaryMarkdownEditor({
  markdown,
  readOnly,
  dialog,
  onChange,
}: Props) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      dialog
        ?.querySelector<HTMLElement>(".diary-markdown-body")
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [dialog]);

  return (
    <MDXEditor
      className="diary-markdown-editor"
      contentEditableClassName="diary-markdown diary-markdown-body"
      markdown={markdown}
      onChange={(value, initial) => {
        if (!initial) onChange(value);
      }}
      placeholder="这一天还没有记录。可以从这里写一笔。"
      readOnly={readOnly}
      overlayContainer={dialog}
      suppressHtmlProcessing
      translation={(key, fallback) => translations[key] ?? fallback}
      plugins={plugins}
    />
  );
}
