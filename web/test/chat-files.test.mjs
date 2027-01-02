// @vitest-environment node
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { replyFiles } from "../src/chatFiles/artifacts.ts";
import { failed, loading, ViewerFailure } from "../src/chatFiles/Viewer.tsx";

const id = "a".repeat(32);
const base = "/api/chat/artifacts/" + id;
const url = (name) => base + "/" + encodeURIComponent(name);
const link = (name) => "[" + name + "](" + url(name) + ")";

test("文件页签只收录同一条助手回复的交付文件，保留文件顺序和中文名称", () => {
  const names = ["读书会.docx", "执行单.PDF", "方案-v2.pptx", "预算.1.xlsx"];
  const content =
    [...names, "其他.md", "预算.1.xlsx"].map(link).join(" · ") +
    " · [打包下载 ZIP](" +
    base +
    ")";
  const files = replyFiles({ id, role: "assistant", content });
  assert.deepEqual(
    files.map((file) => file.name),
    names,
  );
  assert.deepEqual(
    files.map((file) => file.url),
    names.map(url),
  );
  assert.deepEqual(
    files.map((file) => file.format),
    ["docx", "pdf", "pptx", "xlsx"],
  );
  assert.deepEqual(replyFiles({ id, role: "user", content }), []);
  assert.deepEqual(
    replyFiles({ id: "b".repeat(24), role: "assistant", content }),
    [],
  );
});

test("外部地址、不同名链接和路径不进入文件面板", () => {
  const content = [
    "[doc.docx](https://example.com" + url("doc.docx") + ")",
    "[a.pdf](" + url("b.pdf") + ")",
    "[a.xlsx](" + url("a.xlsx") + "?x=1)",
    link("../a.docx"),
    link("a.xls"),
    link("slides.ppt"),
    link("test.png"),
  ].join(" · ");
  assert.deepEqual(replyFiles({ id, role: "assistant", content }), []);
});

test("文件预览的加载和失败状态在内容区居中并复用四格加载提示", () => {
  const loadingHtml = renderToStaticMarkup(loading);
  assert.match(loadingHtml, /class="page-loading" role="status"/);
  assert.match(loadingHtml, /class="brand-mark"/);
  assert.match(loadingHtml, /正在打开文件…/);
  assert.match(loadingHtml, /class="page-loading-label"/);

  for (const html of [
    renderToStaticMarkup(failed),
    renderToStaticMarkup(createElement(ViewerFailure, { cancel: () => {} })),
  ]) {
    assert.match(html, /class="chat-file-message" role="alert"/);
    assert.match(html, /无法预览此文件，请下载后查看。/);
  }
  assert.match(
    renderToStaticMarkup(createElement(ViewerFailure, { cancel: () => {} })),
    /取消编辑/,
  );
});
