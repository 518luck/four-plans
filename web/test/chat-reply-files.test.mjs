import assert from "node:assert/strict";
import { createElement, useMemo } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";
import ChatMarkdown from "../src/ChatMarkdown.tsx";
import { useChatFiles } from "../src/chatFiles/ChatFiles.tsx";

const id = "a".repeat(32);
const base = "/api/chat/artifacts/" + id;
const url = (name) => base + "/" + encodeURIComponent(name);
const link = (name) => "[" + name + "](" + url(name) + ")";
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

function parse(html) {
  return new DOMParser().parseFromString(html, "text/html");
}

test("助手回复把末尾交付链接显示为文件卡片，正文不再出现原始链接", () => {
  const doc = parse(
    renderToStaticMarkup(
      createElement(ChatMarkdown, { prose: true, text: content }),
    ),
  );
  assert.equal(
    doc.querySelector(".ai-chat-prose > p")?.textContent,
    "已经完成执行单和演示文稿。",
  );
  assert.equal(
    [...doc.querySelectorAll(".ai-chat-prose > p")].some((p) =>
      p.textContent.includes("[城市读书会执行单.docx]"),
    ),
    false,
  );
  const cards = [...doc.querySelectorAll(".chat-reply-file")];
  assert.equal(cards.length, 4);
  assert.deepEqual(
    cards.map((card) => card.getAttribute("data-format")),
    ["docx", "pdf", "pptx", "xlsx"],
  );
  assert.deepEqual(
    cards.map(
      (card) => card.querySelector(".chat-reply-file-name").textContent,
    ),
    [
      "城市读书会执行单",
      "城市读书会执行单",
      "城市读书会活动演示",
      "城市读书会预算明细",
    ],
  );
  assert.deepEqual(
    cards.map(
      (card) => card.querySelector(".chat-reply-file-meta").textContent,
    ),
    ["文档 · DOCX", "文档 · PDF", "演示文稿 · PPTX", "电子表格 · XLSX"],
  );
  assert.deepEqual(
    cards.map((card) =>
      card.querySelector(".chat-reply-file-open").getAttribute("href"),
    ),
    names.map(url),
  );
  assert.deepEqual(
    cards.map((card) =>
      card.querySelector(".chat-reply-file-open").hasAttribute("download"),
    ),
    [false, false, false, false],
  );
  assert.deepEqual(
    cards.map((card) =>
      card.querySelector(".chat-reply-file-open").getAttribute("aria-label"),
    ),
    names.map((name) => "打开 " + name),
  );
  for (const [index, card] of cards.entries()) {
    const download = card.querySelector(".chat-reply-file-download");
    assert.equal(download.getAttribute("href"), names.map(url)[index]);
    assert.equal(download.getAttribute("download"), names[index]);
    assert.equal(download.getAttribute("aria-label"), "下载 " + names[index]);
    assert.equal(download.getAttribute("title"), "下载 " + names[index]);
  }
  const zip = doc.querySelector(".chat-reply-files-zip");
  assert.equal(zip.getAttribute("href"), base);
  assert.equal(zip.hasAttribute("download"), true);
  assert.equal(zip.textContent, "全部下载");
});

test("单个交付文件没有全部下载，普通 Markdown 链接保持原样", () => {
  const doc = parse(
    renderToStaticMarkup(
      createElement(ChatMarkdown, {
        prose: true,
        text: "见[说明](https://example.com)。\n\n" + link("预算.xlsx"),
      }),
    ),
  );
  assert.equal(doc.querySelectorAll(".chat-reply-file").length, 1);
  assert.equal(doc.querySelector(".chat-reply-files-zip"), null);
  assert.equal(
    doc.querySelector(".ai-chat-prose a").getAttribute("href"),
    "https://example.com",
  );
  assert.equal(doc.querySelector(".ai-chat-prose a").textContent, "说明");
});

test("非正文回复也使用同一套文件卡片", () => {
  const doc = parse(
    renderToStaticMarkup(createElement(ChatMarkdown, { text: content })),
  );
  assert.equal(doc.querySelectorAll(".chat-reply-file").length, 4);
  assert.equal(doc.querySelector(".ai-chat-prose"), null);
});

test("聊天页只在打开文件时拦截卡片主体，下载按钮和全部下载直接下载", () => {
  const open = vi.fn();
  function Harness() {
    const messages = useMemo(() => [{ id, role: "assistant", content }], []);
    const files = useChatFiles({ open }, "session", messages, () => {});
    return createElement(
      "div",
      { onClick: files.onClick },
      createElement(ChatMarkdown, { prose: true, text: content }),
    );
  }
  render(createElement(Harness));
  const openLink = screen.getByRole("link", {
    name: "打开 城市读书会活动演示.pptx",
  });
  assert.equal(fireEvent.click(openLink), false);
  assert.deepEqual(open.mock.calls, [
    ["artifact", "城市读书会活动演示.pptx", url("城市读书会活动演示.pptx")],
  ]);

  open.mockClear();
  const downloadLink = screen.getByRole("link", {
    name: "下载 城市读书会执行单.docx",
  });
  assert.equal(fireEvent.click(downloadLink), true);
  fireEvent.click(screen.getByRole("link", { name: "全部下载" }));
  assert.deepEqual(open.mock.calls, []);
});

test("完整输出以可直接下载的卡片展示并参与全部下载", () => {
  const log = "command-output-1.log";
  const content =
    "已经完成。\n\n" +
    link("城市读书会执行单.docx") +
    " · " +
    link(log) +
    " · [打包下载 ZIP](" +
    base +
    ")";
  const doc = parse(
    renderToStaticMarkup(
      createElement(ChatMarkdown, { prose: true, text: content }),
    ),
  );
  const cards = [...doc.querySelectorAll(".chat-reply-file")];
  assert.deepEqual(
    cards.map((card) => card.getAttribute("data-format")),
    ["docx", "log"],
  );
  const card = cards[1];
  assert.equal(
    card.querySelector(".chat-reply-file-name").textContent,
    "command-output-1",
  );
  assert.equal(
    card.querySelector(".chat-reply-file-meta").textContent,
    "完整输出 · LOG",
  );
  const open = card.querySelector(".chat-reply-file-open");
  assert.equal(open.getAttribute("href"), url(log));
  assert.equal(open.getAttribute("download"), log);
  assert.equal(open.getAttribute("aria-label"), "下载完整输出 " + log);
  const download = card.querySelector(".chat-reply-file-download");
  assert.equal(download.getAttribute("href"), url(log));
  assert.equal(download.getAttribute("download"), log);
  assert.equal(download.getAttribute("aria-label"), "下载 " + log);
  assert.equal(doc.querySelector(".chat-reply-files-zip").getAttribute("href"), base);

  const only = parse(
    renderToStaticMarkup(
      createElement(ChatMarkdown, { prose: true, text: "只有日志。\n\n" + link(log) }),
    ),
  );
  assert.equal(only.querySelectorAll(".chat-reply-file").length, 1);
  assert.equal(only.querySelector(".chat-reply-files-zip"), null);
});

test("完整输出卡片点击直接下载，不打开文件预览", () => {
  const open = vi.fn();
  const log = "command-output-1.log";
  const content = "已经完成。\n\n" + link(log);
  function Harness() {
    const messages = useMemo(() => [{ id, role: "assistant", content }], []);
    const files = useChatFiles({ open }, "session", messages, () => {});
    return createElement(
      "div",
      { onClick: files.onClick },
      createElement(ChatMarkdown, { prose: true, text: content }),
    );
  }
  render(createElement(Harness));
  const card = screen.getByRole("link", {
    name: "下载完整输出 command-output-1.log",
  });
  assert.equal(card.hasAttribute("download"), true);
  assert.equal(fireEvent.click(card), true);
  const icon = screen.getByRole("link", {
    name: "下载 command-output-1.log",
  });
  assert.equal(icon.hasAttribute("download"), true);
  assert.equal(fireEvent.click(icon), true);
  assert.deepEqual(open.mock.calls, []);
});
