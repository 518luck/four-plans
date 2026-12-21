import assert from "node:assert/strict";
import { test, before } from "node:test";
import { createElement, act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createSnapshotStore,
  defineStore,
} from "@deepseek-ai/dsh-client-store";
import { parseHTML } from "linkedom";
import { loadSsrModule } from "./ssr.mjs";

let createChatHost, ChatSurface, ChatPlugins;
before(async () => {
  ({ createChatHost, ChatSurface } = await loadSsrModule(
    "/src/chatPlugins/host.tsx",
  ));
  ({ ChatPlugins } = await loadSsrModule("/src/chatPlugins/ChatPlugins.tsx"));
});

test("DSH 注册表随插件卸载释放插槽，再加载时无残留", async (t) => {
  const host = createChatHost();
  t.after(() =>
    act(async () => {
      await host.dispose();
    }),
  );
  const { ctx } = host;
  const name = "chat.toolbar";
  const plugin = {
    name: "test-action",
    inject: ["slots"],
    apply(c) {
      c.slots.register({ name, id: "action", order: 1 }, () => null);
    },
  };
  for (let i = 0; i < 2; i++) {
    const extension = ctx.plugin(plugin);
    await extension;
    assert.equal(ctx.slots.entries(name).length, 1);
    await extension.dispose();
    assert.equal(ctx.slots.entries(name).length, 0);
  }
});

function mount(t) {
  const { window } = parseHTML(
    "<html><body><header></header><main></main></body></html>",
  );
  const { document } = window;
  Object.assign(globalThis, {
    window,
    document,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const toolbar = document.querySelector("header");
  const main = document.querySelector("main");
  const root = createRoot(main);
  t.after(async () => {
    await act(() => root.unmount());
    delete globalThis.HTMLElement;
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  return { root, toolbar, main };
}

test("同一会话的两个插件共享 DSH Store，重新打开会话时释放旧状态", async (t) => {
  const { root, toolbar, main } = mount(t);
  const host = createChatHost();
  t.after(() =>
    act(async () => {
      await host.dispose();
    }),
  );
  const store = defineStore({
    init: () => ({ count: 0 }),
    actions: {
      increment(state) {
        state.count++;
      },
    },
  });
  for (const name of ["chat.toolbar", "chat.panels"]) {
    await host.ctx.plugin({
      name,
      inject: ["slots"],
      apply(ctx) {
        ctx.slots.register(
          { name, id: "counter", order: 1, store },
          ({ sessionId, useStore, actions }) =>
            createElement(
              "button",
              { onClick: actions.increment },
              sessionId + useStore((state) => state.count),
            ),
        );
      },
    });
  }
  const value = { toolbar, view: { messages: [], files: {} } };
  await act(() =>
    root.render(createElement(ChatSurface, { value }, host.root)),
  );
  for (const id of ["a", "b", "a"]) {
    let close;
    await act(async () => {
      close = host.openSession(id);
    });
    assert.equal(main.textContent, id + "0");
    await act(() => toolbar.querySelector("button").click());
    assert.equal(main.textContent, id + "1");
    await act(async () => {
      close();
    });
    assert.equal(toolbar.textContent, "");
    assert.equal(main.textContent, "");
  }
});

test("切换会话隔离插件状态，卸载移除工具栏和面板", async (t) => {
  const { root, toolbar, main } = mount(t);
  let mounts = 0;
  function Panel({ label }) {
    const [id] = useState(() => ++mounts);
    return createElement("aside", { "data-label": label }, id);
  }
  async function show(sessionId, label) {
    const files = {
      panel: () => createElement(Panel, { label }),
    };
    await act(async () =>
      root.render(
        createElement(
          StrictMode,
          null,
          createElement(ChatPlugins, {
            sessionId,
            overview: {
              dock: { surface: { layout: { expanded: true, nodes: {} } } },
            },
            toolbar,
            files,
            messages: [],
          }),
        ),
      ),
    );
    if (!sessionId) return;
    assert.equal(
      toolbar.querySelectorAll('button[aria-label="会话摘要"]').length,
      1,
    );
    assert.equal(toolbar.querySelectorAll("button").length, 1);
    assert.equal(main.querySelector("aside").dataset.label, label);
  }
  await show(undefined, "新聊天");
  assert.equal(toolbar.children.length, 0);
  await show("a", "A");
  const first = main.querySelector("aside");
  assert.ok(first);
  await show("a", "A2");
  assert.equal(main.querySelector("aside"), first);
  await show("b", "B");
  assert.notEqual(main.querySelector("aside"), first);
  assert.equal(main.querySelectorAll("aside").length, 1);
  await act(() => root.render(null));
  assert.equal(toolbar.children.length, 0);
  assert.equal(main.children.length, 0);
});

test("分栏共享摘要分页和附件请求，收起后释放，切换会话清空上次结果", async (t) => {
  const { root, toolbar, main } = mount(t);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (path, { signal }) => {
    requests.push({ path, signal });
    if (path.endsWith("/originals")) return Response.json([]);
    const older = path.endsWith("?before=cursor");
    return Response.json({
      runs: [],
      outputs: older
        ? [{ name: path.split("/")[4] + ".txt", messageId: "abc" }]
        : [],
      nextCursor: older ? null : "cursor",
    });
  });
  const live = [];
  const stream = { subscribe: () => () => {}, snapshot: () => live };
  const messages = [
    {
      role: "user",
      id: "q",
      attachments: [{ path: "abc", name: "输入.txt", size: 8 }],
    },
  ];
  const pane = { kind: "pane", host: "dock", activeTabId: "guide" };
  const files = {
    panel: (_, summary) => createElement("aside", null, summary, summary),
  };
  async function show(sessionId, visible) {
    const layout = {
      expanded: true,
      nodes: visible ? { left: pane, right: pane } : {},
      tabs: { guide: { kind: "guide" } },
    };
    await act(async () =>
      root.render(
        createElement(ChatPlugins, {
          toolbar,
          sessionId,
          files,
          messages,
          overview: {
            dock: { surface: { layout } },
            stream,
            sides: { items: [] },
          },
        }),
      ),
    );
  }
  await show("a", true);
  assert.deepEqual(
    requests.map((x) => x.path),
    [
      "/api/chat/sessions/a/originals",
      "/api/chat/sessions/a/overview",
      "/api/chat/sessions/a/overview?before=cursor",
    ],
  );
  assert.equal(main.querySelectorAll('a[download="a.txt"]').length, 2);
  await show("a", true);
  assert.equal(requests.length, 3);
  await show("a", false);
  assert.ok(requests.every((x) => x.signal.aborted));
  await show("b", true);
  assert.equal(requests.length, 6);
  assert.equal(main.querySelectorAll('a[download="a.txt"]').length, 0);
  assert.equal(main.querySelectorAll('a[download="b.txt"]').length, 2);
});

test("文件浮窗保留已收起的摘要时，停靠标签不渲染浮层标题和固定按钮", async (t) => {
  const { root, toolbar, main } = mount(t);
  const live = [];
  const layout = {
    expanded: true,
    floats: ["file"],
    nodes: {
      right: { kind: "pane", host: "dock", activeTabId: "summary" },
      file: { kind: "pane", host: "float", activeTabId: "sheet" },
    },
    tabs: { summary: { kind: "guide" }, sheet: { kind: "artifact" } },
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ runs: [], outputs: [], nextCursor: null }),
  );
  async function render(expanded) {
    await act(async () =>
      root.render(
        createElement(ChatPlugins, {
          toolbar,
          sessionId: "a".repeat(24),
          messages: [],
          files: { panel: (_, summary) => summary },
          overview: {
            dock: { surface: { layout: { ...layout, expanded } } },
            stream: { subscribe: () => () => {}, snapshot: () => live },
            sides: { items: [] },
          },
        }),
      ),
    );
    assert.equal(main.querySelectorAll("[data-slot-error]").length, 0);
    assert.ok(main.querySelector(".chat-summary"));
    assert.equal(main.querySelector('[aria-label="固定到右侧"]'), null);
  }
  await render(true);
  await render(false);
  await render(true);
});

test("侧聊草稿跨面板卸载和会话切换保留，删除分支后清除", async (t) => {
  const { root, main } = mount(t);
  const { SideThread, useSideChats } = await loadSsrModule(
    "/src/chatDock/SideChat.tsx",
  );
  const first = "1".repeat(24),
    second = "2".repeat(24);
  const dock = { store: {}, surface: { layout: { tabs: {} } } };
  const branch = { id: first, inherited: 0 };
  let sides;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    if (path.endsWith("/branches")) return Response.json([]);
    if (path.includes("/runs?")) return Response.json(null);
    return Response.json({
      messages: [
        {
          id: "a".repeat(32),
          role: "assistant",
          content: "调整安排",
          proposal: {
            kind: "reschedule",
            state: "pending",
            moves: [
              {
                id: "meeting",
                title: "例会",
                version: 1,
                from: "2026-10-13",
                deadline: "2026-10-13",
                date: "2026-10-14",
              },
            ],
          },
        },
      ],
    });
  });
  function Session({ parent, id }) {
    sides = useSideChats(parent, dock);
    return id
      ? createElement(SideThread, {
          key: id,
          side: { id, inherited: 0 },
          drafts: sides.drafts,
          refresh: sides.refresh,
        })
      : null;
  }
  async function show(parent, id) {
    await act(async () => root.render(createElement(Session, { parent, id })));
    return main.querySelector("textarea")?.value;
  }
  const parent = "a".repeat(24);
  await show(parent, first);
  const revise = [...main.querySelectorAll("button")].find(
    (button) => button.textContent === "补充要求",
  );
  await act(() => revise.click());
  const draft = main.querySelector("textarea").value;
  assert.equal(draft, "请调整以上方案，");
  await show(parent, null);
  assert.equal(await show(parent, first), draft);
  assert.equal(await show("b".repeat(24), second), "");
  assert.equal(await show(parent, first), draft);
  await show(parent, null);
  window.confirm = () => true;
  t.after(() => {
    delete globalThis.confirm;
  });
  await act(() => sides.remove(branch));
  assert.equal(await show(parent, first), "");
});

test("文件插件和另一个插槽共享资源，保存发布新值，最后一个持有者释放请求", async (t) => {
  const { root, toolbar, main } = mount(t);
  const host = createChatHost();
  t.after(() =>
    act(async () => {
      await host.dispose();
    }),
  );
  const { filePlugin } = await loadSsrModule("/src/chatFiles/plugin.ts");
  const { artifactAddress } = await loadSsrModule(
    "/src/chatFiles/resources.ts",
  );
  const url = "/api/chat/artifacts/abc/" + encodeURIComponent("表格.xlsx");
  const address = artifactAddress(url);
  const requests = [];
  const fetch = t.mock.method(globalThis, "fetch", async (path, init) => {
    requests.push({ path, ...init });
    return init.method === "PUT"
      ? new Response(null, { status: 204 })
      : new Response("A");
  });
  const files = host.ctx.plugin(filePlugin);
  await files;
  const source = host.ctx.resources.source(address);
  assert.equal(source.getSnapshot().status, "loading");
  assert.equal(fetch.mock.callCount(), 0);
  const pin = new AbortController();
  host.ctx.resources.pin(address, pin.signal);
  const render = ({ useResource }) => {
    const { value, status } = useResource(address);
    return value ? new TextDecoder().decode(value) : status;
  };
  await host.ctx.plugin({
    name: "second-reader",
    inject: ["slots"],
    apply(ctx) {
      ctx.slots.register(
        { name: "chat.toolbar", id: "reader", order: 2 },
        render,
      );
    },
  });
  let save;
  const value = {
    toolbar,
    view: {
      messages: [],
      files: {
        panel(props) {
          save = props.saveArtifact;
          return createElement(render, props);
        },
      },
    },
  };
  const close = host.openSession("a");
  await act(async () =>
    root.render(createElement(ChatSurface, { value }, host.root)),
  );
  assert.equal(toolbar.textContent, "A");
  assert.equal(main.textContent, "A");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, url);
  const bytes = new TextEncoder().encode("B").buffer;
  await assert.rejects(
    save("dsh-resource://chat-artifact/abc/%2Fsecret.pdf", bytes),
    /文件地址无效/,
  );
  assert.equal(requests.length, 1);
  const original = artifactAddress(
    "/api/chat/sessions/" + "a".repeat(24) + "/originals/" + "b".repeat(16),
  );
  await assert.rejects(save(original, bytes));
  await assert.rejects(save(address + "/versions/1", bytes));
  await act(() => save(address, bytes));
  assert.equal(requests[1].path, url);
  assert.equal(requests[1].method, "PUT");
  assert.equal(toolbar.textContent, "B");
  assert.equal(main.textContent, "B");
  fetch.mock.mockImplementation(
    async () => new Response(null, { status: 500 }),
  );
  await assert.rejects(save(address, new TextEncoder().encode("C").buffer));
  assert.equal(main.textContent, "B");
  assert.equal(toolbar.textContent, "B");
  await act(async () => {
    close();
  });
  assert.equal(requests[0].signal.aborted, false);
  pin.abort();
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(source.getSnapshot().value, undefined);
  await act(async () => {
    await files.dispose();
  });
  assert.equal(source.getSnapshot().status, "none");
});

test("保存期间重新打开文件，较早的读取不能覆盖已保存的内容", async (t) => {
  const { createArtifactResources } = await loadSsrModule(
    "/src/chatFiles/resources.ts",
  );
  const { provider, saveArtifact } = createArtifactResources();
  const address = "dsh-resource://chat-artifact/abc/plan.docx";
  const saved = new TextEncoder().encode("新稿").buffer;
  const fetch = t.mock.method(globalThis, "fetch");
  for (const status of [200, 500]) {
    const put = Promise.withResolvers();
    const get = Promise.withResolvers();
    fetch.mock.mockImplementation((_, init) =>
      init.method === "PUT" ? put.promise : get.promise,
    );
    const pending = saveArtifact(address, saved);
    const controller = new AbortController();
    const reader = provider
      .open(address, { signal: controller.signal })
      .getReader();
    put.resolve(new Response(null, { status: 204 }));
    await pending;
    get.resolve(new Response("旧稿", { status }));
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();
    assert.deepEqual((await reader.read()).value, { ok: true, value: saved });
    assert.equal((await reader.read()).done, true);
  }
});

test("文件资源拒绝无效路径，保留鉴权错误，取消读取后丢弃旧响应", async (t) => {
  const host = createChatHost();
  t.after(() =>
    act(async () => {
      await host.dispose();
    }),
  );
  const { filePlugin } = await loadSsrModule("/src/chatFiles/plugin.ts");
  await host.ctx.plugin(filePlugin);
  const { resources } = host.ctx;
  const late = Promise.withResolvers();
  const fetch = t.mock.method(globalThis, "fetch", async () => late.promise);
  const bad = resources.source(
    "dsh-resource://chat-artifact/abc/%2Fsecret.pdf",
  );
  const wait = (source) =>
    new Promise((resolve) => {
      const off = source.subscribe(() => {
        if (source.getSnapshot().status !== "loading") resolve(off);
      });
    });
  const stop = await wait(bad);
  assert.equal(bad.getSnapshot().failure.code, "gateway/bad-request");
  assert.equal(fetch.mock.callCount(), 0);
  stop();
  const source = resources.source("dsh-resource://chat-artifact/abc/test.pdf");
  const off = source.subscribe(() => {});
  off();
  assert.ok(fetch.mock.calls[0].arguments[1].signal.aborted);
  fetch.mock.mockImplementation(async () =>
    Response.json({ error: "未登录" }, { status: 401 }),
  );
  const release = await wait(source);
  late.resolve(new Response("stale"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(source.getSnapshot().failure.cause.status, 401);
  assert.equal(source.getSnapshot().value, undefined);
  release();
});

test("延迟进入目录的会话只持有一次，工具栏和面板共享绑定", async (t) => {
  const { root, toolbar, main } = mount(t);
  const host = createChatHost();
  t.after(() =>
    act(async () => {
      await host.dispose();
    }),
  );
  for (const name of ["chat.toolbar", "chat.panels"]) {
    host.ctx.slots.register(
      { name, id: "session", order: 1 },
      ({ sessionId, sessionBinding }) =>
        sessionId + (sessionBinding?.session.id ?? "-"),
    );
  }
  const value = { toolbar, view: { messages: [], files: {} } };
  let close;
  await act(async () => {
    close = host.openSession("abc");
    root.render(createElement(ChatSurface, { value }, host.root));
  });
  const list = createSnapshotStore({ byId: {} });
  const changes = [];
  await act(async () => {
    host.ctx.provide("sessions", {
      list,
      retain(id, { source }) {
        changes.push([id, source]);
        return {
          binding: { session: { id } },
          release: () => changes.push("release"),
        };
      },
    });
  });
  assert.equal(main.textContent, "abc-");
  await act(async () => {
    list.set({ byId: { abc: {} } });
    list.set({ byId: { abc: {} } });
  });
  assert.equal(main.textContent, "abcabc");
  assert.equal(toolbar.textContent, "abcabc");
  await act(async () => {
    close();
  });
  assert.deepEqual(changes, [["abc", "chatPage"], "release"]);
});
