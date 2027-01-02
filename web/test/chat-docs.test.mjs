import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement, StrictMode } from "react";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { initSync } from "@open-agent-artifacts/markdown";
import { getOadSchema } from "@open-agent-artifacts/editor/schema";
import { prosemirrorJSONToYXmlFragment } from "y-prosemirror";
import { acquire, createDoc, decodeDoc, snapshot } from "../src/chatDocs/store";
import { markdownContent, toMarkdown } from "../src/chatDocs/markdown";
import { exportContent, exportFile } from "../src/chatDocs/Share";
import Document from "../src/chatDocs/Document";
import { CreateDocument, mergeDocList } from "../src/chatDocs/plugin";
import { createDock } from "../src/chatDock/dock";
import { toast } from "../src/components/ui/toast";
import { markdownDoc } from "./chat-doc-fixture.mjs";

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

test("迟到的目录不能覆盖本地标题或丢掉新文档，仍会合并其他窗口的新版", () => {
  const dock = createDock("library");
  const other = { ...blank, id: "c".repeat(24), title: "旧标题" };
  dock.rememberDoc(other);
  dock.rememberDoc({ ...blank, title: "正在编辑" });
  dock.rememberDoc({ ...blank, id: "d".repeat(24), title: "刚创建" });
  const merged = mergeDocList(dock.docIndex.getSnapshot(), [
    blank,
    { ...other, revision: 2, title: "其他窗口改名" },
  ]);
  expect(merged.map((doc) => doc.title)).toEqual(
    expect.arrayContaining(["其他窗口改名", "正在编辑", "刚创建"]),
  );
  expect(merged.some((doc) => doc.title === "旧标题")).toBe(false);
});

test("目录新建空白文档后在真实编辑器打开，标题可保存，回车跳到正文", async () => {
  let saved;
  let created;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path, options) => {
      if (options.method === "PUT")
        saved = { ...blank, ...JSON.parse(options.body), revision: 2 };
      if (options.method === "POST") {
        expect(path).toBe(docs);
        created = JSON.parse(options.body);
        saved = { ...blank, ...created };
      }
      return Response.json(saved);
    }),
  );
  const doc = await createDoc(docs);
  expect(created.title).toBe("");
  expect(doc.title).toBe("");
  const dock = createDock("demo");
  const view = render(
    createElement(
      StrictMode,
      null,
      createElement(Document, { url, dock, assistant: "通用助手" }),
    ),
  );
  const title = await screen.findByPlaceholderText("标题");
  expect(title.value).toBe("");
  expect(view.container.querySelector(".oad-prose")?.textContent).toBe("");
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
  const doc = markdownDoc("第一段。\n\n**第二段。**", "出发");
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

test("长标题在编辑器与快照中遵循同一上限，关闭时能保存且不截断表情", async () => {
  const writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_, options) => {
      if (options.method === "PUT") {
        writes.push(JSON.parse(options.body));
        return Response.json({ ...blank, ...writes[0], revision: 2 });
      }
      return Response.json(blank);
    }),
  );
  const props = { url, dock: createDock("title"), assistant: "助手" };
  const view = render(createElement(Document, props));
  const title = await screen.findByPlaceholderText("标题");
  fireEvent.input(title, { target: { value: "字".repeat(199) + "🌞长标题" } });
  expect(title.value).toBe("字".repeat(199));
  view.unmount();
  expect(writes).toHaveLength(1);
  expect(writes[0].title).toBe(title.value);
  const saved = decodeDoc(writes[0].data);
  expect(saved.getText("title").toString()).toBe(title.value);
  saved.destroy();
});

test("历史恢复期间同文档的其他分栏只读，关闭再打开仍等待同一次写入", async () => {
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const target = url + "-restore";
  const old = markdownDoc("原文", "旧标题");
  const version = { ...blank, ...snapshot(old) };
  old.destroy();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_, options) => {
      if (options.method === "PUT") {
        started.resolve();
        await gate.promise;
        return Response.json({ ...version, revision: 3 });
      }
      return Response.json({ ...blank, revision: 2 });
    }),
  );
  const left = await acquire(target);
  const props = { url: target, dock: createDock("restore"), assistant: "助手" };
  const view = render(createElement(Document, props));
  const title = await screen.findByPlaceholderText("标题");
  let restoring;
  await act(async () => {
    restoring = left.restore(version);
    await started.promise;
  });
  expect.soft(title.readOnly).toBe(true);
  view.unmount();
  left.release();
  const reopened = await acquire(target);
  gate.resolve();
  await restoring;
  expect(reopened.getSnapshot().ydoc.getText("title").toString()).toBe(
    "旧标题",
  );
  reopened.release();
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
  let reads = 0;
  const remote = markdownDoc("服务端正文", "新版");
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
      if (++reads === 2)
        return Response.json({ error: "读取失败" }, { status: 503 });
      return Response.json(
        reads > 1 ? { ...blank, ...snapshot(remote), revision: 2 } : blank,
      );
    }),
  );
  const store = await acquire(url);
  store.getSnapshot().ydoc.getText("title").insert(0, "本地");
  await store.flush();
  expect(store.getSnapshot().conflict).toBe(true);
  await expect(store.saveCopy()).rejects.toThrow();
  expect(store.getSnapshot().ydoc.getText("title").toString()).toBe("本地");
  const copy = await store.saveCopy();
  expect(copies).toBe(1);
  expect(copy.title).toBe("本地");
  expect(store.getSnapshot().ydoc.getText("title").toString()).toBe("新版");
  store.release();
  remote.destroy();
});

test("下载的 Markdown 和 HTML 内嵌文档图片，保留外链且不代取", async () => {
  const path = url + "/images/" + "a".repeat(16);
  const doc = markdownDoc(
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

test("目录的文档入口新建空白文档并打开文档标签", async () => {
  let created;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path, options) => {
      expect(path).toBe(docs);
      created = JSON.parse(options.body);
      return Response.json({ ...blank, ...created });
    }),
  );
  const dock = createDock("create");
  render(
    createElement(CreateDocument, {
      sessionId: "a".repeat(24),
      dock,
      library: dock.documents(),
      disabled: false,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "文档" }));
  await waitFor(() => expect(created).toBeDefined());
  expect(created.title).toBe("");
  const body = decodeDoc(created.data);
  expect(body.getXmlFragment("default").length).toBe(0);
  body.destroy();
  await waitFor(() =>
    expect(
      Object.values(dock.store.getSnapshot().bySession.create.layout.tabs).some(
        (tab) => tab.kind === "doc" && tab.contentId === id,
      ),
    ).toBe(true),
  );
});

test("创建文档失败时用 Toast 提示", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ error: "创建文档失败，请重试" }, { status: 500 }),
    ),
  );
  const notify = vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  render(
    createElement(CreateDocument, {
      sessionId: "a".repeat(24),
      dock: createDock("demo"),
      disabled: false,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "文档" }));
  await waitFor(() =>
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "error", title: "创建文档失败，请重试" }),
    ),
  );
  expect(screen.queryByRole("alert")).toBeNull();
});
