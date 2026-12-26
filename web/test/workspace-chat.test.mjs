import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

test("工作区提问栏按账号同步选择，切回前台时读取其他设备的改动", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { default: Input } = await vite.ssrLoadModule(
    "/src/WorkspaceChatInput.tsx",
  );
  const { window } = parseHTML("<html><body><main></main></body></html>");
  window.document.visibilityState = "visible";
  const saved = new Map();
  const remote = new Map();
  const writes = [];
  let account;
  let offline = false;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/settings/workspace-chat");
    if (offline) throw new Error("offline");
    if (options.method === "PUT") {
      const body = JSON.parse(options.body);
      writes.push(body);
      remote.set(account, body.collapsed);
    }
    return Response.json({ collapsed: remote.get(account) ?? null });
  });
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
    account = username;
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
  assert.equal(writes.length, 0);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  await act(() => toggle.click());
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.deepEqual(writes, [{ collapsed: true }]);
  assert.equal((await open("second")).getAttribute("aria-expanded"), "true");
  saved.clear();
  const restored = await open("first");
  assert.equal(restored.getAttribute("aria-expanded"), "false");
  remote.set("first", false);
  await act(() => window.dispatchEvent(new window.Event("focus")));
  assert.equal(restored.getAttribute("aria-expanded"), "true");
  remote.set("first", true);
  await act(() => document.dispatchEvent(new window.Event("visibilitychange")));
  assert.equal(restored.getAttribute("aria-expanded"), "false");
  assert.equal(writes.length, 1);
  offline = true;
  assert.equal((await open("first")).getAttribute("aria-expanded"), "false");
  offline = false;
  const cached = await open("first");
  await act(() => cached.click());
  assert.deepEqual(writes, [{ collapsed: true }, { collapsed: false }]);
  assert.equal((await open("first")).getAttribute("aria-expanded"), "true");

  // 账号尚无偏好时保留本机已收起的选择，后续以账号设置为准。
  saved.set("four-plans-workspace-chat-collapsed-first", "true");
  remote.delete("first");
  assert.equal((await open("first")).getAttribute("aria-expanded"), "false");
  assert.equal(remote.get("first"), true);
  remote.set("first", false);
  assert.equal((await open("first")).getAttribute("aria-expanded"), "true");
  assert.equal(writes.length, 3);
});
