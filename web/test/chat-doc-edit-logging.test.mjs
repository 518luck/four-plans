import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { editorExtensions } from "@open-agent-artifacts/editor";
import { initSync } from "@open-agent-artifacts/markdown";
import { Doc } from "yjs";
import { logger } from "../../shared/logger.ts";
import BottomBar from "../src/chatDocs/BottomBar.tsx";
import { toast } from "../src/components/ui/toast";

initSync({
  module: readFileSync(
    createRequire(import.meta.url).resolve(
      "@open-agent-artifacts/markdown/dist/oad_markdown_bg.wasm",
    ),
  ),
});

test("AI 文档返回无法解析的内容时记录 chat.doc_edit_failed", async (t) => {
  const logs = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => logs.push(entry));
  vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  const ydoc = new Doc();
  const editor = new Editor({
    element: document.body.appendChild(document.createElement("main")),
    extensions: editorExtensions({ ydoc }),
  });
  const view = render(
    createElement(BottomBar, {
      editor,
      mode: "editing",
      assistant: "多云",
      onError() {},
      url: "/api/chat/sessions/" + "a".repeat(24) + "/docs/" + "b".repeat(24),
    }),
  );
  t.onTestFinished(() => {
    view.unmount();
    editor.destroy();
    ydoc.destroy();
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: 123 })),
  );
  fireEvent.click(screen.getByRole("button", { name: "询问 多云" }));
  fireEvent.change(screen.getByRole("textbox", { name: "描述要进行的更改" }), {
    target: { value: "private-instruction" },
  });
  fireEvent.keyDown(screen.getByRole("textbox", { name: "描述要进行的更改" }), {
    key: "Enter",
  });
  await waitFor(() =>
    expect(logs.map((entry) => entry.event)).toContain("chat.doc_edit_failed"),
  );
  expect(JSON.stringify(logs)).not.toContain("private-instruction");
});
