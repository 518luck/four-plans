import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("chat Markdown renders links, nested lists and labelled code, and keeps raw HTML as text", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { default: ChatMarkdown } = await vite.ssrLoadModule(
    "/src/ChatMarkdown.tsx",
  );
  const text = [
    "[查看计划](https://example.test/plans)",
    "",
    "- **今天**",
    "  - 写笔记",
    "",
    "~~~ts",
    "const day = 1;",
    "~~~",
    "",
    "<b>原文</b>",
  ].join("\n");
  const html = renderToStaticMarkup(createElement(ChatMarkdown, { text }));

  assert.match(html, /<a href="https:\/\/example\.test\/plans">查看计划<\/a>/);
  assert.match(html, /<strong>今天<\/strong><ul><li>写笔记<\/li><\/ul>/);
  assert.match(html, /<div>ts<\/div><pre[^>]*><code[^>]*>const day = 1;<\/code>/);
  assert.match(html, /&lt;b&gt;原文&lt;\/b&gt;/);
});
