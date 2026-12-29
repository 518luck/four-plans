import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement, StrictMode } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { initSync } from "@open-agent-artifacts/markdown";
import { getOadSchema } from "@open-agent-artifacts/editor/schema";
import { prosemirrorJSONToYXmlFragment } from "y-prosemirror";
import {
  acquire,
  createDoc,
  decodeDoc,
  fromMessage,
  snapshot,
} from "../src/chatDocs/store";
import { markdownContent, toMarkdown } from "../src/chatDocs/markdown";
import { exportContent, exportFile } from "../src/chatDocs/Share";
import Document from "../src/chatDocs/Document";
import { createDock } from "../src/chatDock/dock";

initSync({
  module: readFileSync(
    createRequire(import.meta.url).resolve(
      "@open-agent-artifacts/markdown/dist/oad_markdown_bg.wasm",
    ),
  ),
});

const docs = "/api/chat/sessions/" + "a".repeat(24) + "/docs";
const id = "b".repeat(24);
const url = docs + "/" + id;
const blank = {
  id,
  revision: 1,
  title: "",
  data: "AAA=",
  updatedAt: "2026-10-13T02:00:00Z",
};
const reply = "# 出发\n\n第一段。\n\n**第二段。**";

test("DockKit 的加号复用当前会话的文档目录，切到文档后布局可重开", () => {
  localStorage.clear();
  const dock = createDock("session");
  const layout = () => dock.store.getSnapshot().bySession.session.layout;
  dock.intents.addTab(layout().activePaneId);
  dock.intents.addTab(layout().activePaneId);
  expect(
    Object.values(layout().tabs).filter((t) => t.kind === "docs"),
  ).toHaveLength(1);
  const tab = dock.openDoc({ ...blank, title: "出发" }, dock.documents());
  expect(Object.values(layout().tabs).some((t) => t.kind === "docs")).toBe(
    false,
  );
  const restored =
    createDock("session").store.getSnapshot().bySession.session.layout;
  expect(restored.tabs[tab]).toMatchObject({ kind: "doc", contentId: id });
  localStorage.clear();
});

test("从助手回复创建后在真实编辑器显示正文和标题，保留格式，回车跳到正文", async () => {
  let saved;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path, options) => {
      if (options.method === "PUT")
        saved = { ...blank, ...JSON.parse(options.body), revision: 2 };
      if (options.method === "POST") {
        expect(path).toBe(docs);
        saved = { ...blank, ...JSON.parse(options.body) };
      }
      return Response.json(saved);
    }),
  );
  await createDoc(docs, reply);
  const dock = createDock("demo");
  const view = render(
    createElement(
      StrictMode,
      null,
      createElement(Document, { url, dock, assistant: "通用助手" }),
    ),
  );
  const title = await screen.findByPlaceholderText("标题");
  expect(title.value).toBe("出发");
  await waitFor(() =>
    expect(view.container.querySelector(".oad-prose strong")?.textContent).toBe(
      "第二段。",
    ),
  );
  expect(view.container.querySelector(".oad-prose").textContent).toBe(
    "第一段。第二段。",
  );
  fireEvent.keyDown(title, { key: "Enter" });
  expect(document.activeElement.classList.contains("ProseMirror")).toBe(true);
  fireEvent.input(title, { target: { value: "向前" } });
  await waitFor(() =>
    expect(dock.docIndex.getSnapshot()[0].title).toBe("向前"),
  );
  view.unmount();
  await waitFor(() => expect(saved.title).toBe("向前"));
});

test("分页、正文和评论随 Yjs 快照重开，导出的文字不含评论", () => {
  const doc = fromMessage(reply);
  doc.getMap("pages").set("next", "第二页");
  doc.getMap("comments:default").set("one", { body: "内部评论" });
  prosemirrorJSONToYXmlFragment(
    getOadSchema(),
    markdownContent("第三段。"),
    doc.getXmlFragment("next"),
  );
  const reopened = decodeDoc(snapshot(doc).data);
  expect(reopened.getMap("comments:default").get("one")).toEqual({
    body: "内部评论",
  });
  const md = toMarkdown(exportContent(reopened));
  expect(md).toContain("# 出发");
  expect(md).toContain("**第二段。**");
  expect(md).toContain("## 第二页");
  expect(md).toContain("第三段。");
  expect(md).not.toContain("内部评论");
  reopened.destroy();
  doc.destroy();
});

test("分栏共用写队列，收起后立即重开仍能看到保存中的修改", async () => {
  const gate = Promise.withResolvers();
  const writes = [];
  let saved = blank;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path, options) => {
      if (options.method === "PUT") {
        const write = JSON.parse(options.body);
        writes.push(write);
        if (writes.length === 1) await gate.promise;
        saved = { ...blank, ...write, revision: write.revision + 1 };
      }
      return Response.json(saved);
    }),
  );
  const [left, right] = await Promise.all([acquire(url), acquire(url)]);
  expect(left).toBe(right);
  const title = left.getSnapshot().ydoc.getText("title");
  title.insert(0, "一");
  const pending = left.flush();
  title.insert(1, "二");
  left.release();
  right.release();
  const third = await acquire(url);
  expect(third.getSnapshot().ydoc.getText("title").toString()).toBe("一二");
  expect(writes).toHaveLength(1);
  gate.resolve();
  await pending;
  expect(writes.map((w) => [w.title, w.revision])).toEqual([
    ["一", 1],
    ["一二", 2],
  ]);
  await third.restore(blank);
  expect(third.getSnapshot().revision).toBe(4);
  expect(third.getSnapshot().ydoc.getText("title").toString()).toBe("");
  third.release();
});

test("保存冲突保留本地文字，另存为独立副本后加载服务端版本", async () => {
  let copies = 0;
  const remote = fromMessage("# 新版\n\n服务端正文");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path, options) => {
      if (options.method === "PUT")
        return Response.json({ error: "冲突" }, { status: 409 });
      if (options.method === "POST") {
        copies++;
        expect(path).toBe(docs);
        return Response.json({
          ...blank,
          ...JSON.parse(options.body),
          id: "c".repeat(24),
        });
      }
      return Response.json(
        copies ? { ...blank, ...snapshot(remote), revision: 2 } : blank,
      );
    }),
  );
  const store = await acquire(url);
  store.getSnapshot().ydoc.getText("title").insert(0, "本地");
  await store.flush();
  expect(store.getSnapshot().conflict).toBe(true);
  const copy = await store.saveCopy();
  expect(copy.title).toBe("本地");
  expect(store.getSnapshot().ydoc.getText("title").toString()).toBe("新版");
  store.release();
  remote.destroy();
});

test("下载的 Markdown 和 HTML 内嵌文档图片，保留外链且不代取", async () => {
  const path = url + "/images/" + "a".repeat(16);
  const doc = fromMessage(
    "![本地](" + path + ")\n\n![外链](https://example.org/image.jpg)",
  );
  const fetchImage = vi.fn(
    async () =>
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "Content-Type": "image/png" },
      }),
  );
  vi.stubGlobal("fetch", fetchImage);
  for (const ext of ["md", "html"]) {
    const result = await (await exportFile(doc, ext)).text();
    expect(result).toContain("data:image/png;base64,AQID");
    expect(result).not.toContain(path);
    expect(result).toContain("https://example.org/image.jpg");
  }
  expect(fetchImage.mock.calls.map(([src]) => src)).toEqual([path, path]);
  doc.destroy();
});
