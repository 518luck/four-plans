import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

test("保存文章期间不能换篇、返回列表、删除或恢复，收到回复后再解锁", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
    plugins: [
      {
        name: "blog-test-editor",
        enforce: "pre",
        load(id) {
          if (id.endsWith("/DiaryMarkdownEditor.tsx"))
            return `import { useEffect } from "react";
            export default function Editor({ onInitialized, onChange }) {
              useEffect(() => { onInitialized(); onChange("修改正文"); }, []);
              return null;
            }`;
        },
      },
    ],
  });
  t.after(() => vite.close());
  const { default: BlogPage } = await vite.ssrLoadModule("/src/BlogPage.tsx");
  await vite.ssrLoadModule("/src/DiaryMarkdownEditor.tsx");
  const { document, window } = parseHTML(
    "<html><body><nav></nav><header></header><main></main></body></html>",
  );
  Object.assign(globalThis, {
    document,
    window,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const root = createRoot(document.querySelector("main"));
  t.after(async () => {
    await act(() => root.unmount());
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.HTMLElement;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const post = {
    id: 1,
    title: "甲",
    content: "原文",
    excerpt: "原文",
    updatedAt: "2026-10-13T01:00:00Z",
    version: 1,
  };
  const listed = Promise.withResolvers();
  const saved = Promise.withResolvers();
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options.method === "PUT") {
      writes.push([url, JSON.parse(options.body)]);
      return saved.promise;
    }
    if (url === "/api/blog/1") return Response.json(post);
    listed.resolve();
    return Response.json([post, { ...post, id: 2, title: "乙" }]);
  });
  function Page() {
    const [dirty, onDirtyChange] = useState(false);
    return createElement(BlogPage, {
      actionsContainer: document.querySelector("header"),
      navigationContainer: document.querySelector("nav"),
      onUnauthorized: assert.fail,
      dirty,
      onDirtyChange,
    });
  }
  await act(() => root.render(createElement(Page)));
  await act(() => listed.promise);
  await act(() => document.querySelector("main button").click());
  const form = document.querySelector("form");
  assert.ok(document.querySelector("header .blog-save:not([disabled])"));
  await act(() =>
    form.dispatchEvent(new window.Event("submit", { bubbles: true })),
  );
  assert.deepEqual(writes, [
    ["/api/blog/1", { title: "甲", content: "修改正文", version: 1 }],
  ]);
  const controls = document.querySelectorAll(
    'nav button, header [aria-label="博客"], header [aria-label="历史记录"], header [aria-label="删除文章"]',
  );
  assert.equal(controls.length, 6);
  for (const button of controls) assert.ok(button.disabled, button.textContent);
  await act(() =>
    saved.resolve(Response.json({ ...post, version: 2, content: "修改正文" })),
  );
  for (const button of controls)
    assert.ok(!button.disabled, button.textContent);
  assert.equal(document.querySelector("form"), form);
});
