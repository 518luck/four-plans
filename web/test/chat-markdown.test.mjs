import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("chat Markdown renders the syntax sample and keeps raw HTML as text", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { default: ChatMarkdown } = await vite.ssrLoadModule(
    "/src/ChatMarkdown.tsx",
  );
  const text = await readFile(
    new URL("./fixtures/markdown-syntax.md", import.meta.url),
    "utf8",
  );
  const html = renderToStaticMarkup(createElement(ChatMarkdown, { text }));

  assert.match(html, /<h[1-6][^>]*>Markdown 语法样例<\/h[1-6]>/);
  assert.match(html, /<h[1-6][^>]*>下划线式标题<\/h[1-6]>/);
  assert.match(html, /<strong>粗体<\/strong>、<em>斜体<\/em>/);
  assert.match(
    html,
    /<del>删除线<\/del>、<code>inline\(\)<\/code> 和 \*转义星号\*/,
  );
  assert.match(html, /<li>第一项<ul><li>嵌套项<\/li><\/ul><\/li>/);
  assert.match(html, /<ol start="3"><li>从三开始<\/li><li>第四项<\/li><\/ol>/);
  assert.match(html, /type="checkbox" checked=""\/> 已完成/);
  assert.match(html, /type="checkbox"\/> 未完成/);
  assert.match(html, /第一行后有硬换行。<br\/>这一行紧接上一行。/);
  assert.match(html, /<blockquote><p>一级引用<\/p><blockquote><p>嵌套引用/);
  assert.match(html, /<hr\/>/);
  assert.match(
    html,
    /<a href="https:\/\/example\.test\/plans" title="计划链接">查看计划<\/a>/,
  );
  assert.match(
    html,
    /<a href="https:\/\/example\.test\/reference">引用链接<\/a>/,
  );
  assert.match(
    html,
    /<a href="https:\/\/example\.test\/auto">https:\/\/example\.test\/auto<\/a>/,
  );
  assert.match(
    html,
    /<a href="https:\/\/example\.test\/autolink">https:\/\/example\.test\/autolink<\/a>/,
  );
  assert.match(
    html,
    /<div>ts<\/div><pre[^>]*><code[^>]*>const day = 1;<\/code>/,
  );
  assert.match(html, /<div>text<\/div><pre[^>]*><code[^>]*>波浪线围栏<\/code>/);
  assert.match(html, /<pre[^>]*><code>缩进代码<\/code>/);
  assert.match(
    html,
    /<table><thead><tr><th[^>]*>项目<\/th><th style="text-align:right">数量<\/th>/,
  );
  assert.match(
    html,
    /<img(?=[^>]*alt="示例图")(?=[^>]*src="\/favicon\.svg")[^>]*>/,
  );
  assert.match(html, /<a href="#note"><sup>note<\/sup><\/a>/);
  assert.match(html, /id="note">note: 脚注说明。/);
  assert.match(html, /&lt;b&gt;原文 HTML&lt;\/b&gt;/);
});
