/**
 * Open Artifacts, a89357a11cabaf4974f0bd67b1f3d45514dc0b8b
 * apps/dashboard/src/viewer/doc/suggestions.ts and
 * packages/doc-schema/src/suggestions.ts (accept/reject).
 * Copyright (c) 2026 Open Artifacts contributors, MIT.
 *
 * Adapted for OAA 0.8.0's suggestion marks / authors. Install the input
 * plugin only in suggesting mode. Track prose, omit OA-specific chips and
 * images, and use grapheme boundaries for the two delete directions.
 */
import {
  SUGGEST_INSERT,
  SUGGEST_DELETE,
  isChangeOrigin,
  type Editor,
  type SuggestionAuthor,
} from "@open-agent-artifacts/editor";
import type { Mark } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { dispatchUndoStep, SUGGESTION_TR_META } from "./undo";

export const owner = { id: "owner", name: "我", kind: "user" } as const;
const suggestingKey = new PluginKey("oaSuggestingMode");

function isSuggestionMark(m: Mark) {
  return m.type.name === SUGGEST_INSERT || m.type.name === SUGGEST_DELETE;
}

/**
 * Look for an existing suggestion mark owned by `authorId` immediately adjacent
 * to `[from, to]` (or overlapping it) inside the same textblock so consecutive
 * keystrokes or delete+insert edits merge under a single `suggestionId`.
 */
function findReusableSuggestion(
  view: EditorView,
  from: number,
  to: number,
  authorId: string,
) {
  const { doc } = view.state;
  const own = (m: Mark) =>
    isSuggestionMark(m) && m.attrs.author?.id === authorId;
  if (from < to) {
    let found: Mark | undefined;
    doc.nodesBetween(from, to, (node) => {
      if (!found && node.isText) found = node.marks.find(own);
      return !found;
    });
    if (found) return found.attrs;
  }
  const left = doc.resolve(from).nodeBefore;
  const right = doc.resolve(to).nodeAfter;
  return left?.marks.find(own)?.attrs ?? right?.marks.find(own)?.attrs;
}

/**
 * Mark selected committed prose as `suggestionDelete`, remove own pending
 * `suggestionInsert` slices, and optionally insert `insertText` marked as
 * `suggestionInsert` — all in ONE atomic transaction under one `suggestionId`.
 */
function applySuggestReplace(
  view: EditorView,
  from: number,
  to: number,
  insertText: string,
  author: SuggestionAuthor,
  collapseTo?: "start" | "end",
): boolean {
  const { state } = view;
  const { schema, doc } = state;
  const insType = schema.marks[SUGGEST_INSERT];
  const delType = schema.marks[SUGGEST_DELETE];
  if (!insType || !delType) return false;

  // Do not silently write unmarked text into a code block.
  if (
    !doc.resolve(from).parent.type.allowsMarkType(insType) ||
    !doc.resolve(to).parent.type.allowsMarkType(insType)
  )
    return true;

  const reusable =
    author.kind === "user"
      ? findReusableSuggestion(view, from, to, author.id)
      : null;
  const attrs = reusable ?? {
    id: crypto.randomUUID(),
    author,
    created_at: Date.now(),
  };
  const insMark = insType.create(attrs);
  const delMark = delType.create(attrs);

  const tr = state.tr.setMeta(SUGGESTION_TR_META, true);

  if (from < to) {
    const slices: {
      from: number;
      to: number;
      action: "delete" | "markDelete" | "skip";
    }[] = [];
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return true;
      const sFrom = Math.max(from, pos);
      const sTo = Math.min(to, pos + node.nodeSize);
      if (sFrom >= sTo) return true;
      const ownIns = node.marks.find(
        (m) => m.type === insType && m.attrs.author?.id === author.id,
      );
      if (ownIns) {
        slices.push({ from: sFrom, to: sTo, action: "delete" });
      } else if (node.marks.some(isSuggestionMark)) {
        // Leave existing deletions or other authors' suggestions untouched.
        slices.push({ from: sFrom, to: sTo, action: "skip" });
      } else {
        slices.push({ from: sFrom, to: sTo, action: "markDelete" });
      }
      return true;
    });

    // Apply in reverse order so deletes never shift earlier slice positions.
    for (let i = slices.length - 1; i >= 0; i--) {
      const s = slices[i];
      if (!s || s.action === "skip") continue;
      if (s.action === "delete") tr.delete(s.from, s.to);
      else tr.addMark(s.from, s.to, delMark);
    }
  }

  if (insertText.length > 0) {
    const insertAt = tr.mapping.map(to);
    const $at = tr.doc.resolve(insertAt);
    // Carry forward non-suggestion marks (e.g., bold/italic) at the caret.
    const inherited = ($at.marks() ?? []).filter((m) => !isSuggestionMark(m));
    const textNode = schema.text(insertText, [...inherited, insMark]);
    tr.insert(insertAt, textNode);
    tr.setSelection(TextSelection.create(tr.doc, insertAt + textNode.nodeSize));
  } else if (collapseTo) {
    const target =
      collapseTo === "start" ? tr.mapping.map(from, -1) : tr.mapping.map(to);
    tr.setSelection(TextSelection.create(tr.doc, target));
  }

  if (tr.docChanged || tr.selectionSet) {
    if (author.kind === "agent") dispatchUndoStep(view, tr.scrollIntoView());
    else view.dispatch(tr.scrollIntoView());
  }
  return true;
}

export function canSuggestChange(editor: Editor, from: number, to: number) {
  const { doc, schema } = editor.state;
  const start = doc.resolve(from);
  return (
    !!suggestingKey.get(editor.state) &&
    from !== to &&
    start.sameParent(doc.resolve(to)) &&
    start.parent.type.allowsMarkType(schema.marks[SUGGEST_INSERT]) &&
    ![SUGGEST_INSERT, SUGGEST_DELETE].some((mark) =>
      doc.rangeHasMark(from, to, schema.marks[mark]),
    )
  );
}

/** Explicit AI preview decisions are separate from adjacent typed edits. */
export function suggestChange(
  editor: Editor,
  from: number,
  to: number,
  insertText: string,
  assistant: string,
) {
  if (!canSuggestChange(editor, from, to)) return false;
  return applySuggestReplace(editor.view, from, to, insertText, {
    id: "assistant",
    kind: "agent",
    name: assistant,
  });
}

function applySuggestDelete(
  view: EditorView,
  direction: "backward" | "forward",
  author: SuggestionAuthor,
) {
  const { selection } = view.state;
  const backward = direction === "backward";
  let { from, to } = selection;
  if (selection.empty) {
    const node = backward
      ? selection.$from.nodeBefore
      : selection.$to.nodeAfter;
    if (!node?.text) return true;
    const segments = new Intl.Segmenter().segment(node.text);
    const char = segments.containing(backward ? node.text.length - 1 : 0);
    if (!char) return true;
    if (backward) from -= char.segment.length;
    else to += char.segment.length;
  }
  return applySuggestReplace(
    view,
    from,
    to,
    "",
    author,
    backward ? "start" : "end",
  );
}

export function startSuggesting(editor: Editor) {
  let composing: { from: number; to: number; size: number } | undefined;
  const input = new Plugin({
    key: suggestingKey,
    filterTransaction(tr) {
      // OAA normally unmarks typed text. Only sync, undo and deliberate
      // review transactions may change the document while suggesting.
      return (
        !tr.docChanged || isChangeOrigin(tr) || !!tr.getMeta(SUGGESTION_TR_META)
      );
    },
    props: {
      handleDOMEvents: {
        // Keep the IME's text node intact. In Chrome, marking the original
        // selection deleted on the first keystroke restarts the composition
        // and leaves that first Pinyin character in the suggestion.
        compositionstart(view) {
          const { selection, doc, tr } = view.state;
          composing = {
            from: selection.from,
            to: selection.to,
            size: doc.content.size,
          };
          if (!selection.empty)
            view.dispatch(
              tr.setSelection(TextSelection.create(doc, selection.to)),
            );
          return false;
        },
        compositionend(view, event) {
          const range = composing;
          composing = undefined;
          if (!range) return false;
          // Let ProseMirror finish its final DOM transaction first.
          queueMicrotask(() => {
            if (view.isDestroyed || !suggestingKey.get(view.state)) return;
            if (!event.data) {
              // The caret may already have moved. The original selection
              // was only collapsed, so the added length is provisional input.
              const added = view.state.doc.content.size - range.size;
              if (added > 0)
                applySuggestReplace(
                  view,
                  range.to,
                  range.to + added,
                  "",
                  owner,
                  "start",
                );
            } else if (range.from !== range.to) {
              applySuggestReplace(view, range.from, range.to, "", owner);
            }
          });
          return false;
        },
      },
      handleTextInput(view, from, to, text) {
        return applySuggestReplace(view, from, to, text, owner);
      },
      handlePaste(view, event) {
        const raw = event.clipboardData?.getData("text/plain") ?? "";
        const text = raw.replace(/\r\n?|\n/g, " ");
        if (!text) return true;
        const { from, to } = view.state.selection;
        return applySuggestReplace(view, from, to, text, owner);
      },
      handleDrop() {
        return true;
      },
      handleKeyDown(view, event) {
        if (event.isComposing) return false;
        if (event.ctrlKey || event.metaKey || event.altKey) return false;
        if (event.key === "Backspace") {
          event.preventDefault();
          return applySuggestDelete(view, "backward", owner);
        }
        if (event.key === "Delete") {
          event.preventDefault();
          return applySuggestDelete(view, "forward", owner);
        }
        if (event.key === "Enter") {
          event.preventDefault();
          return true;
        }
        return false;
      },
    },
  });
  editor.registerPlugin(input, (plugin, plugins) => [plugin, ...plugins]);
  return () => {
    editor.unregisterPlugin(suggestingKey);
  };
}

/** Commit one side of a suggestion and remove the other, in one undo step. */
export function resolveSuggestion(editor: Editor, id: string, accept: boolean) {
  const { state, view } = editor;
  const tr = state.tr.setMeta(SUGGESTION_TR_META, true);
  const discard = accept ? SUGGEST_DELETE : SUGGEST_INSERT;
  const ranges: { from: number; to: number }[] = [];
  tr.doc.descendants((node, pos) => {
    if (!node.isText) return true;
    const end = pos + node.nodeSize;
    for (const m of node.marks) {
      if (!isSuggestionMark(m) || m.attrs.id !== id) continue;
      if (m.type.name === discard) ranges.push({ from: pos, to: end });
      else tr.removeMark(pos, end, m);
    }
    return false;
  });
  for (const r of ranges.reverse()) tr.delete(r.from, r.to);
  if (tr.docChanged) dispatchUndoStep(view, tr);
}
