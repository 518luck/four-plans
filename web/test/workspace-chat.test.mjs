import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

async function workspace(t, path) {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const component = await vite.ssrLoadModule(path);
  const { window } = parseHTML("<html><body><main></main></body></html>");
  window.document.visibilityState = "visible";
  const saved = new Map();
  const observers = new Map();
  const globals = {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (fn) => fn(),
    ResizeObserver: class {
      constructor(callback) {
        this.observe = (element) => {
          this.element = element;
          observers.set(element, callback);
        };
        this.disconnect = () => observers.delete(this.element);
      }
    },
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
  return { component, window, saved, main, root, observers };
}

test("独立滚动区按提问栏实际高度避让，离开后清除占位", async (t) => {
  const { component, main, root, observers } = await workspace(
    t,
    "/src/WorkspaceChatInput.tsx",
  );
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ collapsed: true }),
  );
  await act(() =>
    root.render(
      createElement(component.default, {
        username: "first",
        mascotName: "多云",
        config: { available: [] },
        onMascotChange() {},
      }),
    ),
  );
  const resize = observers.get(main.querySelector("form"));
  const height = () => main.style.getPropertyValue("--workspace-chat-height");
  for (const blockSize of [60, 128, 60]) {
    resize([{ borderBoxSize: [{ blockSize }] }]);
    assert.equal(height(), blockSize + "px");
  }
  await act(() => root.render(null));
  assert.equal(observers.size, 0);
  assert.ok(!height());
});

test("工作区提问栏按账号同步选择，切回前台时读取其他设备的改动", async (t) => {
  const { component, window, saved, main, root } = await workspace(
    t,
    "/src/WorkspaceChatInput.tsx",
  );
  const { default: Input } = component;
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

test("助手只在本机账号首次读到配置且没有可用文本模型时引导改名和配置", async (t) => {
  const { component, window, main, root } = await workspace(
    t,
    "/src/MascotSetup.tsx",
  );
  const { default: Setup, useMascotSetup } = component;
  const configure = t.mock.fn();
  const appearance = { name: "多云", rename: t.mock.fn() };
  function Welcome({ username, config }) {
    const setup = useMascotSetup(username, config);
    return setup.open
      ? createElement(Setup, {
          appearance,
          onDismiss: setup.dismiss,
          onConfigure: configure,
        })
      : null;
  }
  const empty = { providers: [], available: [], settings: {} };
  const show = (username, config = empty) =>
    act(() => root.render(createElement(Welcome, { username, config })));
  const close = () => act(() => root.render(null));
  await show("first", { ...empty, providers: null });
  await show("first", { ...empty, settings: null });
  assert.equal(main.textContent, "");
  await show("first");
  assert.match(main.textContent, /多云.*去配置模型/);
  assert.equal(main.querySelector("input").value, "多云");
  await act(() =>
    main
      .querySelector("form")
      .dispatchEvent(new window.Event("submit", { bubbles: true })),
  );
  assert.equal(configure.mock.callCount(), 1);
  assert.equal(main.textContent, "");
  await close();
  await show("first");
  assert.equal(main.textContent, "");

  const available = [{ id: "trial", name: "示例", models: [{ id: "model" }] }];
  await show("configured", {
    providers: available,
    available,
    settings: { providerId: "removed", model: "old" },
  });
  assert.equal(main.textContent, "");
  await show("configured");
  assert.equal(main.textContent, "");
  await show("other");
  assert.match(main.textContent, /稍后再说/);
  await act(() => main.querySelector('button[type="button"]').click());
  await close();
  await show("other");
  assert.equal(main.textContent, "");
  assert.equal(appearance.rename.mock.callCount(), 0);
  assert.equal(configure.mock.callCount(), 1);
});

test("历史图片读取短暂失败能恢复，连续失败提供重试，切换会话不保留错误", async (t) => {
  const { component, window, main, root } = await workspace(
    t,
    "/src/ChatAttachments.tsx",
  );
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const file = {
    path: "d".repeat(16),
    name: "image.png",
    lines: 0,
    size: 0,
    pages: 1,
  };
  const show = (sessionId) =>
    act(() =>
      root.render(
        createElement(component.ChatAttachments, {
          files: [file],
          sessionId,
        }),
      ),
    );
  const image = () => main.querySelector("img");
  const fail = () =>
    act(() => image().dispatchEvent(new window.Event("error")));
  const retry = () => main.querySelector('[aria-label="重新加载 image.png"]');
  const id = "a".repeat(24);
  const path = `/api/chat/sessions/${id}/attachments/${file.path}/pages/1`;
  await show(id);
  assert.equal(image().getAttribute("src"), path);
  await fail();
  assert.equal(image(), null);
  assert.ok(main.querySelector('[aria-label="正在重新加载图片"]'));
  await act(() => t.mock.timers.tick(1000));
  assert.equal(image().getAttribute("src"), path);
  await fail();
  assert.equal(image(), null);
  assert.ok(retry());
  await act(() => retry().click());
  assert.equal(image().getAttribute("src"), path);
  await fail();
  await show("mascot");
  await act(() => t.mock.timers.tick(1000));
  assert.equal(image().getAttribute("src"), path.replace(id, "mascot"));
  assert.equal(retry(), null);
});
