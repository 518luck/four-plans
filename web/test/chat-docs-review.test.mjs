import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Editor } from "@tiptap/core";
import {
  collectSuggestions,
  editorExtensions,
  selectionToAnchor,
  setLocale,
  threadRange,
} from "@open-agent-artifacts/editor";
import { initSync } from "@open-agent-artifacts/markdown";
import * as Y from "yjs";
import Review from "../src/chatDocs/Review.tsx";
import { fromMessage } from "../src/chatDocs/store";
import { exportFile } from "../src/chatDocs/Share";
import { suggestChange } from "../src/chatDocs/reviewSuggestions.ts";

initSync({
  module: readFileSync(
    createRequire(import.meta.url).resolve(
      "@open-agent-artifacts/markdown/dist/oad_markdown_bg.wasm",
    ),
  ),
});
setLocale("zh");

const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
const input = (value) =>
  fireEvent.change(screen.getByPlaceholderText(/写评论|回复…/), {
    target: { value },
  });
const url = "/api/chat/sessions/one/docs/doc";

function setup(t, { update, field = "default", mode = "editing" } = {}) {
  const ydoc = new Y.Doc();
  if (update) Y.applyUpdate(ydoc, update);
  const element = document.body.appendChild(document.createElement("main"));
  const editor = new Editor({
    element,
    extensions: editorExtensions({ ydoc, field }),
  });
  if (!update) editor.commands.setContent("<p>他非常开心。</p>");
  const props = {
    editor,
    ydoc,
    field,
    mode,
    url,
    assistant: "多云",
    anchor: null,
    openThreads: [],
    onClearAnchor: vi.fn(),
  };
  const screen = render(createElement(Review, props));
  function change(next) {
    Object.assign(props, next);
    screen.rerender(createElement(Review, props));
  }
  function select() {
    editor.commands.setTextSelection({ from: 2, to: 4 });
    change({ anchor: selectionToAnchor(editor) });
    change({ anchor: null });
  }
  function type(text) {
    act(() => {
      const { from, to } = editor.state.selection;
      editor.view.someProp("handleTextInput", (fn) =>
        fn(editor.view, from, to, text),
      );
    });
  }
  t.onTestFinished(() => {
    screen.unmount();
    editor.destroy();
    element.remove();
    ydoc.destroy();
  });
  return { editor, ydoc, select, change, type, unmount: screen.unmount };
}

test("OAA 评论随原文移动并保存，查看模式撤去高亮，切换内页后彼此隔离", async (t) => {
  const { editor, ydoc, select, change, unmount } = setup(t);
  click("评论");
  expect(screen.getByText("暂无评论")).toBeTruthy();
  select();
  input("试试别的说法");
  click("发送");
  await screen.findByPlaceholderText("回复…");
  const [thread] = ydoc.getMap("comments:default").values();
  expect(thread.anchor.quote).toBe("非常");
  expect(threadRange(editor, thread.id)).toEqual({ from: 2, to: 4 });
  act(() => editor.commands.insertContentAt(1, "今天"));
  expect(threadRange(editor, thread.id)).toEqual({ from: 4, to: 6 });
  change({ mode: "viewing" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(editor.view.dom.querySelector("[data-thread]")).toBeNull();
  const update = Y.encodeStateAsUpdate(ydoc);
  unmount();
  const other = setup(t, { update, field: "other" });
  click("评论");
  expect(screen.getByText("暂无评论")).toBeTruthy();
  other.unmount();
  const restored = setup(t, { update });
  restored.change({ openThreads: [thread.id] });
  expect(screen.getByText("试试别的说法")).toBeTruthy();
  expect(threadRange(restored.editor, thread.id)).toEqual({ from: 4, to: 6 });
});

test("复用 OAA 发送、回复、解决、重开与删除操作，按关键字搜索", async (t) => {
  const { editor, select, ydoc } = setup(t);
  select();
  input("建议修改");
  click("发送");
  await screen.findByPlaceholderText("回复…");
  input("改过了");
  click("回复");
  await screen.findByText("改过了");
  click("搜索评论");
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "无关" } });
  expect(screen.getByText("没有匹配的评论")).toBeTruthy();
  fireEvent.change(search, { target: { value: "改过" } });
  click("✓ 解决");
  await screen.findByRole("button", { name: "重新打开" });
  expect(editor.view.dom.querySelector("[data-thread]")).toBeNull();
  click("重新打开");
  await screen.findByPlaceholderText("回复…");
  click("搜索评论");
  vi.stubGlobal("confirm", () => true);
  fireEvent.click(screen.getAllByText("删除")[1]);
  await screen.findByText("这条评论已删除");
  click("删除");
  await screen.findByText("暂无评论");
  expect(ydoc.getMap("comments:default").size).toBe(0);
});

test("顶栏添加整页评论，按回复状态筛选", async (t) => {
  setup(t);
  click("评论与建议");
  fireEvent.click(await screen.findByRole("menuitem", { name: "添加评论" }));
  input("整页建议");
  click("发送");
  await screen.findByText("整页的评论");
  click("筛选评论");
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: "有回复的评论" }),
  );
  expect(screen.getByText("没有匹配的评论")).toBeTruthy();
  click("筛选评论");
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: "全部评论" }),
  );
  expect(screen.getByText("整页建议")).toBeTruthy();
});

test("评论里提到助手按锚点生成回复，正文不变，失去原文时不提交全文", async (t) => {
  const { editor, select } = setup(t);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "特别" })),
  );
  select();
  input("@多云 换个词");
  click("发送");
  await screen.findByText("特别");
  const [path, options] = fetch.mock.calls[0];
  expect(path).toBe(url + "/ask");
  expect(JSON.parse(options.body)).toMatchObject({
    instruction: "换个词",
    selection: "非常",
    before: "他",
    after: "开心。",
  });
  expect(editor.getText()).toBe("他非常开心。");
  act(() => editor.commands.deleteRange({ from: 2, to: 4 }));
  await screen.findByText("原文已被删除或改动");
  input("@多云 再改一次");
  click("回复");
  await screen.findByText("评论原文已删除，请重新选择。");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("先后在两条评论中提到助手，两条回复各归原来的选区", async (t) => {
  const { editor, select, change, ydoc } = setup(t);
  const first = Promise.withResolvers();
  vi.stubGlobal(
    "fetch",
    vi
      .fn(async () => Response.json({ text: "快乐" }))
      .mockReturnValueOnce(first.promise),
  );
  select();
  input("@多云 形容程度");
  click("发送");
  await screen.findByPlaceholderText("回复…");
  editor.commands.setTextSelection({ from: 4, to: 6 });
  change({ anchor: selectionToAnchor(editor) });
  change({ anchor: null });
  input("@多云 形容心情");
  click("发送");
  await screen.findByPlaceholderText("回复…");
  await act(async () => first.resolve(Response.json({ text: "特别" })));
  await screen.findByText("快乐");
  const threads = [...ydoc.getMap("comments:default").values()];
  expect(threads.map((t) => [t.anchor.quote, t.comments.at(-1).body])).toEqual([
    ["非常", "特别"],
    ["开心", "快乐"],
  ]);
});

test("编辑已发出的评论后，助手不会把旧要求的回复追加到新内容下", async (t) => {
  const { select, ydoc } = setup(t);
  const pending = Promise.withResolvers();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => pending.promise),
  );
  select();
  input("@多云 换词");
  click("发送");
  await screen.findByPlaceholderText("回复…");
  click("编辑");
  fireEvent.change(screen.getByDisplayValue("@多云 换词"), {
    target: { value: "保留原文" },
  });
  click("保存");
  await screen.findByText("保留原文");
  await act(async () => pending.resolve(Response.json({ text: "特别" })));
  const [thread] = ydoc.getMap("comments:default").values();
  expect(thread.comments.map((c) => c.body)).toEqual(["保留原文"]);
});

test("助手等待期间锚点随正文平移仍能回复，删除原文则丢弃旧回复", async (t) => {
  const { editor, select, ydoc } = setup(t);
  const first = Promise.withResolvers();
  const next = Promise.withResolvers();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(next.promise),
  );
  select();
  input("@多云 换个词");
  click("发送");
  await screen.findByPlaceholderText("回复…");
  act(() => editor.commands.insertContentAt(1, "今天"));
  await act(async () => first.resolve(Response.json({ text: "特别" })));
  await screen.findByText("特别");
  input("@多云 再换一个");
  click("回复");
  await screen.findByText(/正在回复/);
  act(() => editor.commands.deleteRange({ from: 4, to: 6 }));
  await act(async () => next.resolve(Response.json({ text: "十分" })));
  const [thread] = ydoc.getMap("comments:default").values();
  expect(thread.comments.map((c) => c.body)).toEqual([
    "@多云 换个词",
    "特别",
    "@多云 再换一个",
  ]);
});

test("从回复导入的 Markdown 修订可以审阅，格式变化不拆散建议，导出只保留原文", async (t) => {
  const doc = fromMessage("他{++今天**非常**++}开心。{--旧文--}");
  const { editor, ydoc, change } = setup(t, {
    update: Y.encodeStateAsUpdate(doc),
  });
  doc.destroy();
  const suggestions = collectSuggestions(editor.state.doc);
  expect(suggestions).toMatchObject([
    { inserted: "今天非常" },
    { deleted: "旧文" },
  ]);
  expect((await (await exportFile(ydoc, "txt")).text()).trim()).toBe(
    "他开心。旧文",
  );
  change({ openThreads: [suggestions[0].id] });
  fireEvent.click(screen.getAllByRole("button", { name: "接受建议" })[0]);
  click("拒绝建议");
  expect(editor.getText()).toBe("他今天非常开心。旧文");
});

test("OA 建议模式连续替换文字合并为一条修订，可接受、拒绝并退出建议模式", async (t) => {
  const { editor, type, change } = setup(t, { mode: "suggesting" });
  editor.commands.setTextSelection({ from: 2, to: 4 });
  type("特");
  type("别");
  const [first] = collectSuggestions(editor.state.doc);
  expect(collectSuggestions(editor.state.doc)).toMatchObject([
    { inserted: "特别", deleted: "非常" },
  ]);
  change({ openThreads: [first.id] });
  click("拒绝建议");
  expect(editor.getText()).toBe("他非常开心。");
  editor.commands.setTextSelection({ from: 2, to: 4 });
  type("很");
  click("接受建议");
  expect(editor.getText()).toBe("他很开心。");
  expect(collectSuggestions(editor.state.doc)).toEqual([]);
  act(() => editor.commands.undo());
  expect(collectSuggestions(editor.state.doc)).toMatchObject([
    { inserted: "很", deleted: "非常" },
  ]);
  act(() => editor.commands.redo());
  expect(editor.getText()).toBe("他很开心。");
  change({ mode: "editing" });
  act(() => editor.commands.insertContentAt(1, "今天"));
  expect(editor.getText()).toBe("今天他很开心。");
});

test("OA 修订可恢复，退格按整字删除，粘贴文本覆盖选区", async (t) => {
  const { editor, type, ydoc, unmount } = setup(t, { mode: "suggesting" });
  editor.commands.setTextSelection(2);
  type("🌞");
  fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
  expect(editor.getText()).toBe("他非常开心。");
  editor.commands.setTextSelection({ from: 2, to: 4 });
  act(() =>
    editor.view.someProp("handlePaste", (fn) =>
      fn(editor.view, { clipboardData: { getData: () => "十分" } }),
    ),
  );
  expect(collectSuggestions(editor.state.doc)).toMatchObject([
    { inserted: "十分", deleted: "非常" },
  ]);
  const update = Y.encodeStateAsUpdate(ydoc);
  unmount();
  const restored = setup(t, { update });
  click("评论与建议");
  fireEvent.click(await screen.findByRole("menuitem", { name: /查看建议/ }));
  click("接受建议");
  expect(restored.editor.getText()).toBe("他十分开心。");
});

test("建议模式下中文组字替换只记最终字词，取消组字不留下拼音", async (t) => {
  const { editor, type } = setup(t, { mode: "suggesting" });
  const target = editor.view.dom;
  // happy-dom maps CompositionEvent to Event, which drops the data field.
  const endComposition = (data) =>
    act(async () => {
      fireEvent(
        target,
        Object.assign(new Event("compositionend", { bubbles: true }), { data }),
      );
    });
  editor.commands.setTextSelection({ from: 2, to: 4 });
  fireEvent.compositionStart(target, { data: "非常" });
  fireEvent.compositionUpdate(target, { data: "te" });
  type("te");
  await endComposition("");
  expect(editor.getText()).toBe("他非常开心。");
  expect(collectSuggestions(editor.state.doc)).toEqual([]);
  editor.commands.setTextSelection({ from: 2, to: 4 });
  fireEvent.compositionStart(target, { data: "非常" });
  fireEvent.compositionUpdate(target, { data: "tebie" });
  type("tebie");
  const end = editor.state.selection.to;
  editor.commands.setTextSelection({ from: end - 5, to: end });
  fireEvent.compositionUpdate(target, { data: "特别" });
  type("特别");
  await endComposition("特别");
  expect(collectSuggestions(editor.state.doc)).toMatchObject([
    { inserted: "特别", deleted: "非常" },
  ]);
  expect(editor.getText()).toBe("他非常特别开心。");
});

test("取消组字时即便光标移到后面，也只移除本次输入的拼音", async (t) => {
  const { editor, type } = setup(t, { mode: "suggesting" });
  const target = editor.view.dom;
  editor.commands.setTextSelection(2);
  fireEvent.compositionStart(target);
  fireEvent.compositionUpdate(target, { data: "te" });
  type("te");
  editor.commands.setTextSelection(6);
  await act(async () => {
    fireEvent(
      target,
      Object.assign(new Event("compositionend", { bubbles: true }), {
        data: "",
      }),
    );
  });
  expect(collectSuggestions(editor.state.doc)).toEqual([]);
  expect(editor.getText()).toBe("他非常开心。");
});

test("同段选区提交 AI 建议后仍可拒绝，不能覆盖已有待审建议", async (t) => {
  const { editor, change } = setup(t, { mode: "suggesting" });
  act(() => {
    expect(suggestChange(editor, 2, 4, "特别", "多云")).toBe(true);
  });
  const [suggestion] = collectSuggestions(editor.state.doc);
  expect(suggestion).toMatchObject({
    inserted: "特别",
    deleted: "非常",
    author: { kind: "agent", name: "多云" },
  });
  expect(suggestChange(editor, 2, 4, "新内容", "多云")).toBe(false);
  change({ openThreads: [suggestion.id] });
  click("拒绝建议");
  expect(editor.getText()).toBe("他非常开心。");
});
