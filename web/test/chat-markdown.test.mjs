import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

let vite;
let ChatMarkdown;
let revealText;
before(async () => {
  vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  ({ default: ChatMarkdown, revealText } = await vite.ssrLoadModule(
    "/src/ChatMarkdown.tsx",
  ));
});
after(() => vite?.close());

function render(text, props) {
  return renderToStaticMarkup(createElement(ChatMarkdown, { text, ...props }));
}

test("chat Markdown renders the syntax sample and keeps raw HTML as text", async () => {
  const text = await readFile(
    new URL("./fixtures/markdown-syntax.md", import.meta.url),
    "utf8",
  );
  const html = render(text);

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
  const lastFrame = render(text, {
    additions: [
      { start: 0, time: 0 },
      { start: 4, time: 16 },
    ],
  });
  assert.equal(lastFrame.replace(/<\/?span\b[^>]*>/g, ""), html);
});

test("incomplete Chinese emphasis, links and code do not flash their delimiters", () => {
  const preview = (text) => render(text, { streaming: true });
  const text = "先挑一件**十分钟内**能完成的小事。";
  for (let end = 1; end <= text.length; end++) {
    const prefix = text.slice(0, end);
    const html = preview(prefix);
    assert.equal(html.replace(/<[^>]+>/g, ""), prefix.replaceAll("*", ""));
  }
  assert.match(preview("先挑一件**十分钟"), /<strong>十分钟<\/strong>/);
  assert.doesNotMatch(preview("看[计划](https://exam"), /<a |https|\[/);
  assert.match(preview("运行 `slice("), /<code>slice\(<\/code>/);
  assert.doesNotMatch(preview("示例\n\n```ts\nfoo()\n``"), /`/);
  assert.doesNotMatch(preview("| 计划 | 时间 |\n| --- |"), /\||---/);
  assert.match(render("保留 *"), /保留 \*/);
});

test("only the new part of a reply fades, preserving Markdown and escaped HTML", () => {
  const text = "完成。\n\n**完成。**\n\n```ts\nrun()\n```\n\n<b>原文</b>";
  const html = render(text, {
    streaming: true,
    additions: [{ start: text.indexOf("**"), time: 0 }],
  });
  assert.match(html, /<p>完成。<\/p>/);
  assert.match(
    html,
    /<strong><span class="ai-chat-addition"[^>]*>完成。<\/span>/,
  );
  assert.match(html, /<code[^>]*><span [^>]*>run\(\)<\/span>/);
  assert.match(html, /&lt;b&gt;原文&lt;\/b&gt;/);
  assert.doesNotMatch(render(text), /ai-chat-addition/);
});

test("thinking keeps plain text and fades only the newest characters", () => {
  const previous = "## 思考\n**保留原文**\n";
  const text = previous + "<br>👩🏽‍💻";
  const html = renderToStaticMarkup(
    revealText(text, [
      { start: previous.length, time: 0 },
      { start: previous.length + 4, time: 16 },
    ]),
  );
  assert.ok(html.startsWith(previous));
  assert.equal(html.match(/class="ai-chat-addition"/g).length, 2);
  assert.equal(html.replace(/<[^>]+>/g, ""), previous + "&lt;br&gt;👩🏽‍💻");
  assert.equal(revealText(text), text);
});
