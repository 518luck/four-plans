// @vitest-environment node
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { replyFiles, splitReplyDelivery } from "../src/chatFiles/artifacts.ts";
import { failed, loading, ViewerFailure } from "../src/chatFiles/Viewer.tsx";
import { configureWasmSource } from "../src/chatFiles/wasm.ts";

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

test("回复末尾的交付链接拆成文件卡片和打包下载，正文保持不变", () => {
  const names = [
    "城市读书会执行单.docx",
    "城市读书会执行单.pdf",
    "城市读书会活动演示.pptx",
    "城市读书会预算明细.xlsx",
  ];
  const body = "已经完成执行单和演示文稿。\n\n需要你补充现场统筹的电话。";
  const content =
    body +
    "\n\n" +
    names.map(link).join(" · ") +
    " · [打包下载 ZIP](" +
    base +
    ")";
  const delivery = splitReplyDelivery(content);
  assert.equal(delivery.body, body);
  assert.deepEqual(
    delivery.files.map((file) => file.name),
    names,
  );
  assert.deepEqual(
    delivery.files.map((file) => file.format),
    ["docx", "pdf", "pptx", "xlsx"],
  );
  assert.deepEqual(
    delivery.files.map((file) => file.url),
    names.map(url),
  );
  assert.equal(delivery.zip, base);
  assert.deepEqual(splitReplyDelivery(body), { body, files: [] });
});

test("只把完整的末尾交付块换成卡片，正文、普通链接和其他文件链接保持文本", () => {
  const single = "见[说明](https://example.com)。\n\n" + link("预算.xlsx");
  const delivery = splitReplyDelivery(single);
  assert.equal(delivery.body, "见[说明](https://example.com)。");
  assert.equal(delivery.files.length, 1);
  assert.equal(delivery.files[0].name, "预算.xlsx");
  assert.equal(delivery.zip, undefined);

  for (const content of [
    "正文 " + link("方案.docx"),
    "正文\n\n" + link("方案.docx") + " 后记",
    "正文\n\n" + link("方案.docx") + " · [外部](https://example.com)",
    "正文\n\n" +
      link("方案.docx") +
      " · [其他.docx](" +
      base.replace(id, "b".repeat(32)) +
      "/" +
      encodeURIComponent("其他.docx") +
      ")",
    "正文\n\n[方案.docx](https://example.com" + url("方案.docx") + ")",
    "正文\n\n" + link("方案.docx") + " · [打包下载 ZIP](" + base + "/)",
    "正文\n\n" +
      link("方案.docx") +
      " · [打包下载 ZIP](" +
      url("方案.docx") +
      ")",
  ]) {
    const kept = splitReplyDelivery(content);
    assert.equal(kept.body, content);
    assert.deepEqual(kept.files, []);
    assert.equal(kept.zip, undefined);
  }
});

test("完整输出链接参与卡片解析，但不进入可预览文件页签", () => {
  const log = "command-output-1.log";
  const content =
    "完成。\n\n" +
    link("报告.docx") +
    " · " +
    link(log) +
    " · [打包下载 ZIP](" +
    base +
    ")";
  const delivery = splitReplyDelivery(content);
  assert.deepEqual(
    delivery.files.map((file) => [file.name, file.format]),
    [
      ["报告.docx", "docx"],
      [log, "log"],
    ],
  );
  assert.equal(delivery.zip, base);
  assert.deepEqual(
    replyFiles({ id, role: "assistant", content }).map((file) => file.name),
    ["报告.docx"],
  );
  const other = "完成。\n\n" + link("notes.log");
  assert.deepEqual(splitReplyDelivery(other), { body: other, files: [] });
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

test("查看器热更新重复配置 WASM 来源时忽略已初始化的错误", () => {
  let configured = 0;
  configureWasmSource(() => configured++);
  assert.equal(configured, 1);

  configureWasmSource(() => {
    throw new Error(
      "react-docx: setWasmSource must be called before the first parse/serialize call initializes WASM",
    );
  });

  assert.throws(
    () =>
      configureWasmSource(() => {
        throw new Error("其他错误");
      }),
    /其他错误/,
  );
});
