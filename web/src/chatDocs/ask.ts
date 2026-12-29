// Adapted from Open Artifacts apps/dashboard/src/viewer/doc/DocBottomBar.tsx
// a89357a11cabaf4974f0bd67b1f3d45514dc0b8b, MIT © 2026 Open Artifacts contributors.
// Four Plans uses the whole document when there is no selection. Keep the
// ProseMirror snapshot as well as the passage so previews cannot overwrite edits.
import { suggestionIds, type Editor } from "@open-agent-artifacts/editor";
import { isNodeEmpty } from "@tiptap/core";
import { Slice, type Node } from "@tiptap/pm/model";
import {
  CHAT_DOC_MAX_CONTEXT,
  CHAT_DOC_MAX_TEXT,
  type ChatDocEdit,
} from "../../../shared/chatDocs";
import { request } from "../api";
import { toMarkdown } from "./markdown";
import { dispatchUndoStep } from "./undo";

export function truncateLabel(text: string, max = 32): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function extractAskAnchor(editor: Editor) {
  const { selection } = editor.state;
  let { from, to } = selection;

  // The toolbar can receive a click before ProseMirror's selectionchange.
  const domSel = window.getSelection();
  if (
    from === to &&
    domSel &&
    !domSel.isCollapsed &&
    domSel.anchorNode &&
    domSel.focusNode &&
    editor.view.dom.contains(domSel.anchorNode) &&
    editor.view.dom.contains(domSel.focusNode)
  ) {
    try {
      const a = editor.view.posAtDOM(domSel.anchorNode, domSel.anchorOffset);
      const b = editor.view.posAtDOM(domSel.focusNode, domSel.focusOffset);
      from = Math.min(a, b);
      to = Math.max(a, b);
    } catch {
      // Keep ProseMirror's selection if the DOM just changed.
    }
  }
  return askRange(editor, from, to);
}

function leafText(node: Node) {
  return node.type.name === "hardBreak" ? "\n" : "";
}

export function askRange(editor: Editor, from: number, to: number) {
  const { doc } = editor.state;
  return {
    doc,
    from,
    to,
    selection: doc.textBetween(from, to, "\n", leafText),
    before:
      from === to
        ? ""
        : doc
            .textBetween(
              Math.max(0, from - CHAT_DOC_MAX_CONTEXT),
              from,
              "\n",
              leafText,
            )
            .slice(-CHAT_DOC_MAX_CONTEXT),
    after:
      from === to
        ? ""
        : doc
            .textBetween(
              to,
              Math.min(doc.content.size, to + CHAT_DOC_MAX_CONTEXT),
              "\n",
              leafText,
            )
            .slice(0, CHAT_DOC_MAX_CONTEXT),
  };
}

export type AskAnchor = ReturnType<typeof extractAskAnchor>;

// OAA serializes an empty paragraph as "<br>". Preserve empty structures
// such as table templates, which also contain no text.
export function isBlankPage(doc: Node) {
  return doc.content.content.every(
    (node) =>
      node.type.name === "paragraph" &&
      isNodeEmpty(node, { ignoreWhitespace: true }),
  );
}

// An @mention just adds a comment. Only the toolbar replaces this range.
export function rewriteIssue({ doc, from, to }: AskAnchor) {
  const target = from === to ? doc : doc.cut(from, to);
  if (suggestionIds(target).length)
    return "请先处理修改范围内的待审建议，或选择其他文字。";
  if (from === to) return;
  // Selections are sent as text. Embedded objects would disappear on accept.
  let embedded = false;
  target.descendants((node) => {
    if (node.isLeaf && !node.isText && !leafText(node)) embedded = true;
  });
  if (embedded) return "选区含图片或其他非文字内容，请只选择文字。";
}

export async function askDoc(
  url: string,
  anchor: AskAnchor,
  instruction: string,
  signal: AbortSignal,
) {
  const { doc, from, to, selection, before, after } = anchor;
  if (from !== to && !selection.trim())
    throw new Error("请选中文字，或取消选择后修改全文。");
  const text = selection || isBlankPage(doc) ? "" : toMarkdown(doc.toJSON());
  if ((selection || text).length > CHAT_DOC_MAX_TEXT)
    throw new Error("内容过长，请选中较短的文字再试。");
  const edit: ChatDocEdit = {
    instruction,
    text,
    selection,
    before,
    after,
  };
  const result = await request<{ text: string }>(url + "/ask", {
    method: "POST",
    body: JSON.stringify(edit),
    signal,
    timeoutMs: 120_000,
  });
  return result.text;
}

export function applyPreview(editor: Editor, anchor: AskAnchor, next: Node) {
  const { doc, from, to } = anchor;
  const { tr } = editor.state;
  if (from === to) {
    tr.replaceWith(0, doc.content.size, next.content);
  } else if (
    next.childCount === 1 &&
    next.firstChild?.type.name === "paragraph" &&
    doc.resolve(from).sameParent(doc.resolve(to)) &&
    doc.resolve(from).parent.inlineContent
  ) {
    // Inline changes must not split the paragraph or lose existing emphasis.
    const content = next.firstChild.content;
    if (
      content.childCount === 1 &&
      content.firstChild?.isText &&
      !content.firstChild.marks.length
    )
      tr.insertText(content.firstChild.textContent, from, to);
    else tr.replaceWith(from, to, content);
  } else {
    tr.replaceRange(from, to, Slice.maxOpen(next.content));
  }
  dispatchUndoStep(editor.view, tr);
}
