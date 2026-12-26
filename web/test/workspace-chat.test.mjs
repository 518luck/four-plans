import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

test("工作区提问栏重新打开时按账号恢复最后一次收起或展开的选择", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { default: Input } = await vite.ssrLoadModule(
    "/src/WorkspaceChatInput.tsx",
  );
  const { window } = parseHTML("<html><body><main></main></body></html>");
  const saved = new Map();
  const globals = {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (fn) => fn(),
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    },
  };
  Object.assign(globalThis, globals);
  const main = window.document.querySelector("main");
  const root = createRoot(main);
  t.after(async () => {
    await act(() => root.unmount());
    for (const key of Object.keys(globals)) delete globalThis[key];
  });

  async function open(username) {
    await act(() => root.render(null));
    await act(() =>
      root.render(
        createElement(Input, {
          username,
          mascotName: "多云",
          config: { available: [] },
          onMascotChange() {},
        }),
      ),
    );
    return main.querySelector("button[aria-expanded][aria-label$='询问多云']");
  }

  const toggle = await open("first");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  await act(() => toggle.click());
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal((await open("second")).getAttribute("aria-expanded"), "true");
  const restored = await open("first");
  assert.equal(restored.getAttribute("aria-expanded"), "false");
  await act(() => restored.click());
  assert.equal((await open("first")).getAttribute("aria-expanded"), "true");
});
