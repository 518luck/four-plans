import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Editor } from "@tiptap/core";
import {
  collectSuggestions,
  editorExtensions,
  OadEditor,
  setLocale,
} from "@open-agent-artifacts/editor";
import { initSync } from "@open-agent-artifacts/markdown";
import { Doc } from "yjs";
import BottomBar from "../src/chatDocs/BottomBar.tsx";
import { toast } from "../src/components/ui/toast.tsx";
import {
  resolveSuggestion,
  startSuggesting,
  suggestChange,
} from "../src/chatDocs/reviewSuggestions.ts";

initSync({
  module: readFileSync(
    createRequire(import.meta.url).resolve(
      "@open-agent-artifacts/markdown/dist/oad_markdown_bg.wasm",
    ),
  ),
});

const url = "/api/chat/sessions/one/docs/doc";
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));

function setup(t, content = "", media) {
  const ydoc = new Doc();
  const editor = new Editor({
    element: document.body.appendChild(document.createElement("main")),
    extensions: editorExtensions({ ydoc, media }),
  });
  if (content) editor.commands.setContent(content);
  const onError = vi.fn();
  const bar = (mode) =>
    createElement(BottomBar, {
      editor,
      mode,
      assistant: "多云",
      onError,
      url,
    });
  const view = render(bar("editing"));
  t.onTestFinished(() => {
    view.unmount();
    editor.destroy();
    ydoc.destroy();
  });
  return { editor, onError, setMode: (mode) => view.rerender(bar(mode)) };
}

function ask() {
  click("询问 多云");
  const input = screen.getByRole("textbox", { name: "描述要进行的更改" });
  fireEvent.change(input, { target: { value: "  改得有文采  " } });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
}

test("表格和列表使用 OAA 原生命令，建议模式可撤销，查看模式隐藏工具", async (t) => {
  const { editor, setMode } = setup(t);
  click("插入表格");
  expect(editor.getJSON().content[0].type).toBe("table");
  expect(editor.getJSON().content[0].content).toHaveLength(3);
  setMode("suggesting");
  expect(screen.queryByLabelText("插入表格")).toBeNull();
  click("撤销");
  expect(editor.isEmpty).toBe(true);
  setMode("editing");
  click("列表");
  fireEvent.click(await screen.findByRole("menuitem", { name: "编号列表" }));
  expect(editor.getJSON().content[0].type).toBe("orderedList");
  setMode("viewing");
  expect(screen.queryByLabelText("文档工具")).toBeNull();
});

test("选区询问有上下文，确认前不修改，接受时保留相邻内容且可一步撤销", async (t) => {
  const { editor } = setup(t, "<p>这很美。</p>");
  editor.commands.setTextSelection({ from: 2, to: 3 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "**非常**" })),
  );
  ask();
  await screen.findByRole("region", { name: "修改预览" });
  const [path, options] = fetch.mock.calls[0];
  expect(path).toBe(url + "/ask");
  expect(JSON.parse(options.body)).toEqual({
    instruction: "改得有文采",
    text: "",
    selection: "很",
    before: "这",
    after: "美。",
  });
  expect(editor.getText()).toBe("这很美。");
  click("接受");
  expect(editor.getText()).toBe("这非常美。");
  expect(editor.getHTML()).toContain("<strong>非常</strong>");
  editor.commands.undo();
  expect(editor.getText()).toBe("这很美。");
});

test("跨段改写只替换选区，随后手动修改分开撤销", async (t) => {
  const { editor } = setup(t, "<p>首甲</p><p>乙尾</p>");
  editor.commands.setTextSelection({ from: 2, to: 6 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "壹\n\n贰" })),
  );
  ask();
  await screen.findByText("仅替换选中文字");
  expect(JSON.parse(fetch.mock.calls[0][1].body).selection).toBe("甲\n乙");
  click("接受");
  expect(editor.getText()).toBe("首壹\n\n贰尾");
  editor.commands.insertContentAt(1, "文");
  expect(editor.getText()).toBe("文首壹\n\n贰尾");
  editor.commands.undo();
  expect(editor.getText()).toBe("首壹\n\n贰尾");
  editor.commands.undo();
  expect(editor.getText()).toBe("首甲\n\n乙尾");
});

test("建议模式仅允许正文行内选区，助手创建可拒绝的修订", async (t) => {
  const { editor, setMode, onError } = setup(t, "<p>这很美。</p>");
  const stop = startSuggesting(editor);
  setMode("suggesting");
  editor.commands.setTextSelection(1);
  click("询问 多云");
  expect(onError).toHaveBeenCalledWith(expect.stringContaining("选中"));
  expect(screen.queryByLabelText("描述要进行的更改")).toBeNull();
  editor.commands.setTextSelection({ from: 2, to: 3 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "**非常**" })),
  );
  ask();
  await screen.findByText("仅建议修改选中文字");
  expect(editor.getText()).toBe("这很美。");
  click("创建建议");
  const proposals = collectSuggestions(editor.state.doc);
  expect(proposals).toMatchObject([
    {
      inserted: "非常",
      deleted: "很",
      author: { kind: "agent", name: "多云" },
    },
  ]);
  resolveSuggestion(editor, proposals[0].id, false);
  expect(editor.getText()).toBe("这很美。");
  stop();
});

test("快捷键打开询问，整段选区可以转成标题", async (t) => {
  const { editor } = setup(t, "<p>第一段</p><p>第二段</p>");
  editor.commands.setTextSelection({ from: 1, to: 4 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "## 段落标题" })),
  );
  fireEvent.keyDown(editor.view.dom, { key: "j", metaKey: true });
  const input = screen.getByRole("textbox", { name: "描述要进行的更改" });
  fireEvent.change(input, { target: { value: "改成二级标题" } });
  click("提交修改要求");
  await screen.findByText("仅替换选中文字");
  click("接受");
  expect(editor.getJSON().content.map((item) => item.type)).toEqual([
    "heading",
    "paragraph",
  ]);
  expect(editor.getText()).toBe("段落标题\n\n第二段");
});

test("媒体菜单通过 OAA 上传并插入图片", async (t) => {
  const src = "/api/chat/files/1.png";
  const upload = vi.fn(async (file) => ({
    name: file.name,
    mime: file.type,
    url: src,
  }));
  const { editor } = setup(t, "", () => ({ upload }));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
  const file = new File(["mock"], "图.png", { type: "image/png" });
  const input = screen.getByLabelText("选择本地图片");
  const pick = vi.spyOn(input, "click");
  click("媒体");
  fireEvent.click(await screen.findByRole("menuitem", { name: "上传图片" }));
  expect(pick).toHaveBeenCalledOnce();
  fireEvent.change(input, { target: { files: [file] } });
  expect(upload).toHaveBeenCalledWith(file, expect.any(Function));
  await vi.waitFor(() =>
    expect(editor.getJSON().content[0]).toMatchObject({
      type: "image",
      attrs: { src },
    }),
  );
});

test("图片链接复用 OadEditor 的网址弹框及校验，确认后插入正文", async (t) => {
  setLocale("zh", { persist: false });
  const ydoc = new Doc();
  const ready = vi.fn();
  const view = render(
    createElement(OadEditor, {
      ydoc,
      user: { id: "owner", name: "我", color: "#4094ed" },
      onReady: ready,
    }),
  );
  t.onTestFinished(() => {
    view.unmount();
    ydoc.destroy();
  });
  const [editor] = ready.mock.calls[0];
  render(
    createElement(BottomBar, {
      editor,
      mode: "editing",
      assistant: "多云",
      url,
      onError: vi.fn(),
    }),
  );
  click("媒体");
  fireEvent.click(await screen.findByRole("menuitem", { name: "图片链接" }));
  const input = await screen.findByPlaceholderText("图片网址");
  fireEvent.change(input, { target: { value: "错误网址" } });
  click("确定");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(input, { target: { value: "example.test/1.png" } });
  click("确定");
  await waitFor(() =>
    expect(editor.getJSON().content[0]).toMatchObject({
      type: "image",
      attrs: { src: "https://example.test/1.png" },
    }),
  );
});

test("空文档可起草，无选区改全文，拒绝不改动原稿", async (t) => {
  const { editor } = setup(t);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "# 初稿\n\n正文" })),
  );
  ask();
  await screen.findByText("替换全文");
  expect(JSON.parse(fetch.mock.calls[0][1].body).text).toBe("");
  click("接受");
  expect(editor.getJSON().content[0].type).toBe("heading");
  const first = editor.getJSON();
  fetch.mockClear();
  ask();
  await screen.findByText("替换全文");
  expect(JSON.parse(fetch.mock.calls[0][1].body).text).toContain("# 初稿");
  click("拒绝");
  expect(editor.getJSON()).toEqual(first);
});

test("从建议切回编辑后，全文和含待审修订的选区不能被改写，其余选区仍可修改", async (t) => {
  const { editor, onError } = setup(t, "<p>这里很美。</p><p>原稿</p>");
  const stop = startSuggesting(editor);
  expect(suggestChange(editor, 3, 4, "非常", "多云")).toBe(true);
  stop();
  const pending = collectSuggestions(editor.state.doc);
  expect(pending).toMatchObject([{ inserted: "非常", deleted: "很" }]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "新稿" })),
  );
  for (const range of [1, { from: 2, to: 6 }]) {
    editor.commands.setTextSelection(range);
    click("询问 多云");
    expect(screen.queryByLabelText("描述要进行的更改")).toBeNull();
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining("建议"));
  }
  const end = editor.state.doc.content.size - 1;
  editor.commands.setTextSelection({ from: end - 2, to: end });
  ask();
  await screen.findByText("仅替换选中文字");
  click("接受");
  expect(editor.state.doc.lastChild.textContent).toBe("新稿");
  expect(collectSuggestions(editor.state.doc)).toEqual(pending);
});

test("空 Markdown 结果不能清空原稿", async (t) => {
  const { editor } = setup(t, "<p>原稿</p>");
  const notify = vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "<br>" })),
  );
  ask();
  await waitFor(() =>
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: expect.stringContaining("空"),
      }),
    ),
  );
  expect(screen.queryByRole("button", { name: "接受" })).toBeNull();
  expect(editor.getText()).toBe("原稿");
});

test("表格即使尚未填入文字也属于改写内容", async (t) => {
  const { editor } = setup(t);
  click("插入表格");
  editor.commands.setTextSelection(4);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "新稿" })),
  );
  ask();
  await screen.findByText("替换全文");
  expect(JSON.parse(fetch.mock.calls[0][1].body).text).toContain("|");
});

test("改写时保留同行内换行，禁止把夹有图片的选区当作纯文字覆盖", async (t) => {
  const { editor, onError } = setup(t, "<p>前甲<br>乙后</p>");
  editor.commands.setTextSelection({ from: 2, to: 5 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "壹\n贰" })),
  );
  ask();
  await screen.findByText("仅替换选中文字");
  expect(JSON.parse(fetch.mock.calls[0][1].body).selection).toBe("甲\n乙");
  click("接受");
  expect(editor.getHTML()).toContain("前壹<br>贰后");
  editor.commands.setContent(
    '<p>甲</p><img src="https://example.com/image.png"><p>乙</p>',
  );
  editor.commands.selectAll();
  click("询问 多云");
  expect(screen.queryByLabelText("描述要进行的更改")).toBeNull();
  expect(onError).toHaveBeenLastCalledWith(expect.stringContaining("图片"));
});

test("预览后编辑正文禁止覆盖，切到查看模式终止生成", async (t) => {
  const { editor, setMode, onError } = setup(t, "<p>原稿</p>");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "新稿" })),
  );
  ask();
  await screen.findByText("替换全文");
  editor.commands.setContent("<p>手改</p>");
  click("接受");
  expect(onError).toHaveBeenCalledWith(expect.stringContaining("文档已更改"));
  expect(editor.getText()).toBe("手改");
  const pending = Promise.withResolvers();
  fetch.mockClear().mockReturnValueOnce(pending.promise);
  ask();
  setMode("viewing");
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  pending.resolve(Response.json({ text: "过期" }));
});
