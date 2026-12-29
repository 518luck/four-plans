import init, { parse, serialize } from "@open-agent-artifacts/markdown";
import wasm from "@open-agent-artifacts/markdown/dist/oad_markdown_bg.wasm?url";
import type { JSONContent } from "@tiptap/core";

let ready: ReturnType<typeof init> | undefined;

export function prepareMarkdown() {
  return (ready ??= init({ module_or_path: wasm }).catch((error) => {
    ready = undefined;
    throw error;
  }));
}

export function markdownContent(text: string): JSONContent & { type: "doc" } {
  return JSON.parse(parse(text));
}

export function toMarkdown(json: JSONContent): string {
  return serialize(JSON.stringify(json));
}
