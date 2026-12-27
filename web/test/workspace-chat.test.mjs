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
  const onSpeaking = t.mock.fn();
  const configure = t.mock.fn();
  const appearance = { name: "多云", rename: t.mock.fn() };
  function Welcome({ username, config }) {
    const setup = useMascotSetup(username, config);
    return setup.open
      ? createElement(Setup, {
          appearance,
          onSpeaking,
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

test("未配置模型时助手用浏览器朗读，自动播放受限可以手动重听，关闭即停止", async (t) => {
  const { component, window, main, root } = await workspace(
    t,
    "/src/MascotSetup.tsx",
  );
  const speak = t.mock.fn();
  const cancel = t.mock.fn();
  window.speechSynthesis = { speak, cancel };
  window.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  t.after(() => {
    delete window.speechSynthesis;
    delete window.SpeechSynthesisUtterance;
  });
  const onSpeaking = t.mock.fn();
  const render = () =>
    act(() =>
      root.render(
        createElement(component.default, {
          appearance: { name: "小雨", rename() {} },
          onSpeaking,
          onDismiss() {},
          onConfigure() {},
        }),
      ),
    );
  await render();
  await render();
  assert.equal(speak.mock.callCount(), 1);
  const first = speak.mock.calls[0].arguments[0];
  assert.equal(first.lang, "zh-CN");
  assert.match(first.text, /小雨.*模型/);
  await act(() => first.onerror({ error: "not-allowed" }));
  assert.match(main.textContent, /点击.*朗读/);
  await act(() => main.querySelector('[aria-label="朗读配置提示"]').click());
  assert.equal(speak.mock.callCount(), 2);
  const again = speak.mock.calls[1].arguments[0];
  await act(() => again.onstart());
  assert.equal(onSpeaking.mock.calls.at(-1).arguments[0], true);
  await act(() => root.render(null));
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(onSpeaking.mock.calls.at(-1).arguments[0], false);
});

test("工作区无模型时可以点击模型入口或提交消息唤起助手，不发送聊天请求", async (t) => {
  const { component, window, main, root } = await workspace(
    t,
    "/src/WorkspaceChatInput.tsx",
  );
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    return Response.json({ collapsed: false });
  });
  const onSetup = t.mock.fn();
  const show = (providerLoadError = "") =>
    act(() =>
      root.render(
        createElement(component.default, {
          username: "first",
          mascotName: "多云",
          config: {
            available: [],
            providers: [],
            settings: {},
            providerLoadError,
          },
          onSetup,
          onMascotChange() {},
        }),
      ),
    );
  await show();
  await act(() => main.querySelector(".chat-model").click());
  assert.equal(onSetup.mock.callCount(), 1);
  const input = main.querySelector("textarea");
  const paste = new window.Event("paste", { bubbles: true, cancelable: true });
  paste.clipboardData = {
    files: [],
    getData: () => "待整理的计划\n".repeat(12),
  };
  await act(() => input.dispatchEvent(paste));
  const send = () =>
    act(() =>
      main
        .querySelector("form")
        .dispatchEvent(
          new window.Event("submit", { bubbles: true, cancelable: true }),
        ),
    );
  await send();
  assert.equal(onSetup.mock.callCount(), 2);
  assert.match(main.textContent, /待整理的计划/);
  assert.doesNotMatch(main.textContent, /请先在个人设置/);
  await show("读取失败");
  await send();
  assert.equal(onSetup.mock.callCount(), 2);
  assert.match(main.textContent, /读取失败.*重试/);
  assert.ok(!requests.includes("/api/chat/send"));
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
