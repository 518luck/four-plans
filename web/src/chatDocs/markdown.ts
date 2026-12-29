import init, { parse, serialize } from "@open-agent-artifacts/markdown";
import wasm from "@open-agent-artifacts/markdown/dist/oad_markdown_bg.wasm?url";
import { SUGGEST_MARKS } from "@open-agent-artifacts/editor/schema";
import type { JSONContent } from "@tiptap/core";

let ready: ReturnType<typeof init> | undefined;

export function prepareMarkdown() {
  return (ready ??= init({ module_or_path: wasm }).catch((error) => {
    ready = undefined;
    throw error;
  }));
}

// OAA parses {++…++} and {--…--} without IDs, but its review UI and
// original() only recognize identified suggestions. A style change may
// split one suggestion into several adjacent text nodes.
function identifySuggestions(node: JSONContent) {
  let previous: { type: string; id: string } | undefined;
  for (const child of node.content ?? []) {
    if (child.content) identifySuggestions(child);
    const mark = child.marks?.find((m) =>
      SUGGEST_MARKS.some((type) => type === m.type),
    );
    if (!mark || mark.attrs?.id) {
      previous = undefined;
      continue;
    }
    if (previous?.type !== mark.type)
      previous = { type: mark.type, id: crypto.randomUUID() };
    mark.attrs = { ...mark.attrs, id: previous.id };
  }
}

export function markdownContent(text: string): JSONContent & { type: "doc" } {
  const doc = JSON.parse(parse(text));
  identifySuggestions(doc);
  return doc;
}

export function toMarkdown(json: JSONContent): string {
  return serialize(JSON.stringify(json));
}
