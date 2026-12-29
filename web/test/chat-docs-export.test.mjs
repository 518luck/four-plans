import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { initSync } from "@open-agent-artifacts/markdown";
import { getOadSchema } from "@open-agent-artifacts/editor/schema";
import { prosemirrorJSONToYDoc } from "y-prosemirror";
import { unzipSync, strFromU8 } from "fflate";
import { fromMessage } from "../src/chatDocs/store";
import Share, { exportFile } from "../src/chatDocs/Share";

initSync({
  module: readFileSync(
    createRequire(import.meta.url).resolve(
      "@open-agent-artifacts/markdown/dist/oad_markdown_bg.wasm",
    ),
  ),
});

const path =
  "/api/chat/sessions/" +
  "a".repeat(24) +
  "/docs/" +
  "b".repeat(24) +
  "/images/" +
  "c".repeat(16);

function imageDoc(t) {
  const ydoc = fromMessage("# 图文\n\n![春天](" + path + ")");
  t.onTestFinished(() => ydoc.destroy());
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { "Content-Type": "image/png" },
        }),
    ),
  );
  return ydoc;
}

test("下载纯文本时保留手动换行、公式和图片说明", async (t) => {
  const doc = fromMessage(
    "甲  \n乙\n\n$$\na+b=c\n$$\n\n有 $c+d$。\n\n![春天](" + path + ")",
  );
  t.onTestFinished(() => doc.destroy());
  const text = await (await exportFile(doc, "txt")).text();
  expect(text).toContain("甲\n乙");
  expect(text).toContain("a+b=c");
  expect(text).toContain("c+d");
  expect(text).toContain("春天");
  expect(text).not.toContain(path);
});

async function choose(ydoc, name) {
  const notify = vi.fn();
  render(createElement(Share, { ydoc, notify }));
  fireEvent.click(screen.getByRole("button", { name: "分享" }));
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  return notify;
}

test("复制 Markdown 时保留上传图片，避免写入需要登录的内部地址", async (t) => {
  const ydoc = imageDoc(t);
  const writeText = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue();
  await choose(ydoc, "复制 Markdown");
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  const [text] = writeText.mock.calls[0];
  expect(text).not.toContain(path);
  expect(text).toContain("data:image/png;base64,AQID");
});

test("系统仅能分享文本时复用已导出的内容，不泄露需要登录的图片路径", async (t) => {
  const ydoc = imageDoc(t);
  const share = vi.fn();
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: share,
  });
  t.onTestFinished(() => delete navigator.share);
  await choose(ydoc, "系统分享");
  await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
  const [{ text }] = share.mock.calls[0];
  expect(text).not.toContain(path);
  expect(text).toContain("data:image/png;base64,AQID");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("已上传图片不可用时 Word 导出失败，不能用内部地址替代图片", async (t) => {
  const ydoc = imageDoc(t);
  const { MarkdownDocx } = await import("markdown-docx");
  vi.spyOn(MarkdownDocx.defaultOptions, "imageAdapter").mockResolvedValue(null);
  await expect(exportFile(ydoc, "docx").then(() => true)).rejects.toThrow(
    /图片/,
  );
});

test("保留在文档编辑器填写的图片说明，Word 导出把图片写入文件而非内部地址", async (t) => {
  const doc = prosemirrorJSONToYDoc(
    getOadSchema(),
    {
      type: "doc",
      content: [
        {
          type: "image",
          attrs: { src: path, alt: "示例.png", caption: "图一 杭州西湖" },
        },
      ],
    },
    "default",
  );
  t.onTestFinished(() => doc.destroy());
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { "Content-Type": "image/png" },
        }),
    ),
  );
  const { MarkdownDocx } = await import("markdown-docx");
  vi.spyOn(MarkdownDocx.defaultOptions, "imageAdapter").mockResolvedValue({
    width: 1,
    height: 1,
    type: "png",
    data: new Uint8Array([1, 2, 3]),
  });
  const file = await exportFile(doc, "docx");
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const xml = strFromU8(files["word/document.xml"]);
  expect(xml).not.toContain(path);
  expect(
    Object.keys(files).some((filename) =>
      /^word\/media\/.+\.png$/.test(filename),
    ),
  ).toBe(true);
  expect.soft(xml.includes("图一 杭州西湖")).toBe(true);
  for (const ext of ["md", "txt", "html"]) {
    const text = await (await exportFile(doc, ext)).text();
    expect.soft(text.includes("图一 杭州西湖"), ext).toBe(true);
  }
});
