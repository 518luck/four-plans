import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { createElement, act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import {
  createSnapshotStore,
  defineStore,
} from "@deepseek-ai/dsh-client-store";
import { beijingDate } from "../../shared/planDates.mts";
import { createChatHost, ChatSurface } from "../src/chatPlugins/host.tsx";
import { ChatPlugins } from "../src/chatPlugins/ChatPlugins.tsx";
import { SideThread, useSideChats } from "../src/chatDock/SideChat.tsx";
import { filePlugin } from "../src/chatFiles/plugin.ts";
import { artifactAddress } from "../src/chatFiles/resources.ts";
import { dockPlugin } from "../src/chatDock/plugin.tsx";
import { useDock } from "../src/chatDock/dock.ts";
import { summaryPlugin } from "../src/chatDock/Summary.tsx";

// 插槽树由测试布局驱动，面板几何留给浏览器测试。
vi.mock("../src/chatDock/Panel.tsx", async () => {
  const { createElement, Fragment } = await import("react");
  return {
    default: ({ dock, renderTab }) =>
      createElement(Fragment, null, dock.renderTabs(renderTab)),
  };
});

test("DSH 注册表随插件卸载释放插槽，再加载时无残留", async (t) => {
  const host = createChatHost();
  disposeHost(t, host);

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
  document.body.innerHTML = "<header></header><main></main>";
  const toolbar = document.querySelector("header");
  const main = document.querySelector("main");
  const root = createRoot(main);
  let unmounted = false;
  async function unmount() {
    if (unmounted) return;
    unmounted = true;
    await act(() => root.unmount());
    main.remove();
  }
  t.onTestFinished(unmount);
  return { root, toolbar, main, unmount };
}

function disposeHost(t, host, unmount) {
  t.onTestFinished(async () => {
    await unmount?.();
    await act(async () => {
      await host.dispose();
    });
  });
}

test("同一会话的两个插件共享 DSH Store，重新打开会话时释放旧状态", async (t) => {
  const { root, toolbar, main, unmount } = mount(t);
  const host = createChatHost();
  disposeHost(t, host, unmount);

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

test("新聊天发送第一条消息后才显示摘要和文档，打开入口不请求会话", async (t) => {
  const { root, toolbar, main } = mount(t);
  // The panel's exit animation is covered separately; keep this test on the
  // immediate layout when reduced motion is requested.
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json([]));
  const runs = [];
  function Draft({ started }) {
    const dock = useDock("");
    const { layout } = dock.surface;
    return createElement(ChatPlugins, {
      sessionId: "",
      toolbar,
      messages: [],
      started,
      files: {},
      overview: {
        dock: {
          ...dock,
          renderTabs: (render) =>
            render(layout.tabs[layout.nodes[layout.activePaneId].activeTabId]),
        },
        stream: { subscribe: () => () => {}, snapshot: () => runs },
        sides: { items: [] },
      },
    });
  }
  await act(async () => root.render(createElement(Draft, { started: false })));
  const button = (name) =>
    toolbar.querySelector(`button[aria-label="${name}"]`);
  assert.equal(button("会话摘要"), null);
  assert.equal(button("会话文档"), null);
  await act(async () => root.render(createElement(Draft, { started: true })));
  assert.ok(button("会话摘要"));
  assert.ok(button("会话文档"));
  const iconPaths = (node) =>
    [...node.querySelectorAll("svg path")].map((path) =>
      path.getAttribute("d"),
    );
  assert.equal(button("会话文档").getAttribute("aria-expanded"), "false");
  assert.equal(button("会话文档").getAttribute("title"), "会话文档");
  assert.deepEqual(iconPaths(button("会话文档")), [
    "M15 3v18",
    "m10 15-3-3 3-3",
  ]);
  await act(async () => button("会话文档").click());
  assert.match(main.textContent, /发送第一条消息后/);
  assert.equal(button("会话文档").getAttribute("aria-expanded"), "true");
  assert.equal(button("会话文档").getAttribute("title"), "收起侧边栏");
  assert.deepEqual(iconPaths(button("会话文档")), ["M15 3v18", "m8 9 3 3-3 3"]);
  await act(async () => button("会话文档").click());
  assert.equal(main.textContent, "");
  assert.equal(button("会话文档").getAttribute("aria-expanded"), "false");
  assert.equal(button("会话文档").getAttribute("title"), "会话文档");
  assert.deepEqual(iconPaths(button("会话文档")), [
    "M15 3v18",
    "m10 15-3-3 3-3",
  ]);
  await act(async () => button("会话文档").click());
  assert.match(main.textContent, /发送第一条消息后/);
  await act(async () => button("会话摘要").click());
  assert.match(main.textContent, /暂无会话记录/);
  await act(async () => button("会话文档").click());
  assert.equal(main.textContent, "");
  await act(async () => button("会话文档").click());
  assert.match(main.textContent, /发送第一条消息后/);
  await act(async () => button("会话摘要").click());
  assert.match(main.textContent, /暂无会话记录/);
  await act(async () => button("会话摘要").click());
  assert.equal(main.textContent, "");
  assert.equal(fetch.mock.calls.length, 0);
});

function summaryDraft(toolbar, messages = []) {
  const live = [];
  const stream = { subscribe: () => () => {}, snapshot: () => live };
  return function Draft({ trajectory = false, started = true }) {
    const dock = useDock("");
    const { layout } = dock.surface;
    return createElement(ChatPlugins, {
      sessionId: "",
      toolbar,
      messages,
      started,
      trajectory,
      files: {},
      overview: {
        dock: {
          ...dock,
          renderTabs: (render) =>
            render(layout.tabs[layout.nodes[layout.activePaneId].activeTabId]),
        },
        stream,
        sides: { items: [] },
      },
    });
  };
}

async function finishAsideAnimation(aside) {
  await act(async () => {
    aside.dispatchEvent(
      new window.Event("animationend", { bubbles: true, cancelable: true }),
    );
  });
}

test("摘要作为对话右侧卡片打开，不展开 DockKit 面板，轨迹视图下隐藏并禁用", async (t) => {
  const { root, toolbar, main } = mount(t);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query.includes("min-width: 1280px"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const Draft = summaryDraft(toolbar);
  const toggle = () => toolbar.querySelector("[data-summary-toggle]");
  await act(async () => root.render(createElement(Draft, {})));
  assert.equal(main.querySelector(".chat-summary-aside"), null);
  await act(async () => toggle().click());
  const aside = main.querySelector(".chat-summary-aside");
  assert.ok(aside);
  assert.equal(aside.dataset.presentation, "docked");
  assert.equal(aside.dataset.state, "open");
  assert.equal(aside.dataset.motion, "enter");
  assert.equal(toggle().getAttribute("aria-expanded"), "true");
  assert.equal(toggle().getAttribute("aria-controls"), aside.id);
  assert.ok(aside.querySelector(".chat-summary-title"));
  assert.match(aside.textContent, /暂无会话记录/);
  assert.equal(main.querySelector(".chat-dock"), null);
  await act(async () =>
    root.render(createElement(Draft, { trajectory: true })),
  );
  assert.equal(main.querySelector(".chat-summary-aside"), null);
  assert.equal(toggle().disabled, true);
  assert.equal(toggle().getAttribute("aria-expanded"), "false");
  await act(async () =>
    root.render(createElement(Draft, { trajectory: false })),
  );
  assert.equal(main.querySelector(".chat-summary-aside").dataset.state, "open");
  assert.equal(toggle().disabled, false);
  await act(async () => toggle().click());
  // 收起时保留卡片播放退出动画，动画结束后卸载。
  const closing = main.querySelector(".chat-summary-aside");
  assert.ok(closing);
  assert.equal(closing.dataset.state, "closing");
  assert.equal(closing.dataset.motion, "exit");
  assert.equal(closing.getAttribute("aria-hidden"), "true");
  assert.equal(closing.inert, true);
  assert.equal(toggle().getAttribute("aria-expanded"), "false");
  await finishAsideAnimation(closing);
  assert.equal(main.querySelector(".chat-summary-aside"), null);
  assert.equal(main.querySelector(".chat-dock"), null);
});

test("窄屏摘要为浮层，点外部、按 Esc 或再次点入口收起", async (t) => {
  const { root, toolbar, main } = mount(t);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const Draft = summaryDraft(toolbar);
  const toggle = () => toolbar.querySelector("[data-summary-toggle]");
  const open = () => act(async () => root.render(createElement(Draft, {})));
  const aside = () => main.querySelector(".chat-summary-aside");
  await open();
  await act(async () => toggle().click());
  assert.equal(aside().dataset.presentation, "overlay");
  // 点击顶栏入口由入口自己切换，不先被外部点击收起。
  await act(async () => {
    toggle().dispatchEvent(
      new window.Event("pointerdown", { bubbles: true, cancelable: true }),
    );
  });
  assert.ok(aside());
  await act(async () => {
    document.body.dispatchEvent(
      new window.Event("pointerdown", { bubbles: true, cancelable: true }),
    );
  });
  assert.equal(aside().dataset.state, "closing");
  await finishAsideAnimation(aside());
  assert.equal(aside(), null);
  await act(async () => toggle().click());
  assert.ok(aside());
  await act(async () => {
    document.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.equal(aside().dataset.state, "closing");
  await finishAsideAnimation(aside());
  assert.equal(aside(), null);
  await act(async () => toggle().click());
  assert.ok(aside());
  await act(async () => toggle().click());
  assert.equal(aside().dataset.state, "closing");
  await finishAsideAnimation(aside());
  assert.equal(aside(), null);
});

test("窄屏摘要的附件可放大，按 Esc 只关闭预览", async (t) => {
  const { root, toolbar, main } = mount(t);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const Draft = summaryDraft(toolbar, [
    {
      id: "a".repeat(24),
      role: "user",
      content: "查看图片",
      attachments: [
        { path: "b".repeat(16), name: "图.png", lines: 0, size: 0, pages: 1 },
      ],
    },
  ]);
  await act(async () => root.render(createElement(Draft)));
  fireEvent.click(toolbar.querySelector("[data-summary-toggle]"));
  const aside = () => main.querySelector(".chat-summary-aside");
  assert.equal(aside().dataset.presentation, "overlay");
  fireEvent.click(screen.getByLabelText("查看附件 图.png"));
  const zoom = await screen.findByLabelText("放大图片");
  fireEvent.pointerDown(zoom);
  fireEvent.click(zoom);
  assert.equal(aside().dataset.state, "open");
  fireEvent.keyDown(screen.getByLabelText("适应窗口"), { key: "Escape" });
  assert.ok(!screen.queryByLabelText("关闭预览"));
  assert.equal(aside().dataset.state, "open");
});

test("窄屏摘要浮层中点击定位后收起卡片", async (t) => {
  const { root, toolbar, main } = mount(t);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) =>
    path.endsWith("/originals")
      ? Response.json([])
      : Response.json({ runs: [], turnIds: [], outputs: [], nextCursor: null }),
  );
  const jumps = [];
  const live = [];
  const stream = { subscribe: () => () => {}, snapshot: () => live };
  const messages = [
    {
      role: "user",
      id: "q",
      content: "问题",
      attachments: [{ path: "abc", name: "a.png", size: 4 }],
    },
  ];
  function Draft() {
    const dock = useDock("");
    const { layout } = dock.surface;
    return createElement(ChatPlugins, {
      sessionId: "",
      toolbar,
      messages,
      started: true,
      files: {},
      overview: {
        dock: {
          ...dock,
          renderTabs: (render) =>
            render(layout.tabs[layout.nodes[layout.activePaneId].activeTabId]),
        },
        stream,
        sides: { items: [] },
        locate: (id, trace) => jumps.push([id, trace]),
      },
    });
  }
  await act(async () => root.render(createElement(Draft)));
  await act(async () => toolbar.querySelector("[data-summary-toggle]").click());
  const aside = () => main.querySelector(".chat-summary-aside");
  assert.equal(aside().dataset.presentation, "overlay");
  await act(async () =>
    aside().querySelector('[aria-label="定位消息"]').click(),
  );
  assert.deepEqual(jumps, [["q", false]]);
  assert.equal(aside().dataset.state, "closing");
  await finishAsideAnimation(aside());
  assert.equal(aside(), null);
});

test("减少动态效果时摘要立即开关，不保留退出节点", async (t) => {
  const { root, toolbar, main } = mount(t);
  vi.stubGlobal("matchMedia", (query) => ({
    matches:
      query.includes("prefers-reduced-motion") ||
      query.includes("min-width: 1280px"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const Draft = summaryDraft(toolbar);
  const toggle = () => toolbar.querySelector("[data-summary-toggle]");
  await act(async () => root.render(createElement(Draft, {})));
  await act(async () => toggle().click());
  const aside = main.querySelector(".chat-summary-aside");
  assert.ok(aside);
  assert.equal(aside.dataset.state, "open");
  assert.equal(aside.dataset.motion, undefined);
  await act(async () => toggle().click());
  assert.equal(main.querySelector(".chat-summary-aside"), null);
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
      renderFile: () => createElement(Panel, { label }),
    };
    await act(async () =>
      root.render(
        createElement(
          StrictMode,
          null,
          createElement(ChatPlugins, {
            sessionId,
            started: true,
            overview: {
              dock: {
                surface: { layout: { expanded: true, nodes: {} } },
                renderTabs: (render) => render({ kind: "artifact" }),
              },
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
    assert.equal(
      toolbar.querySelectorAll('button[aria-label="会话文档"]').length,
      1,
    );
    assert.equal(toolbar.querySelectorAll("button").length, 2);
    assert.equal(main.querySelector("aside").dataset.label, label);
  }
  await show(undefined, "切换中");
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
  const jumps = [];
  let failedId;
  const failures = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path, { signal }) => {
    requests.push({ path, signal });
    if (path.endsWith("/originals")) return Response.json([]);
    const older = path.endsWith("?before=cursor");
    return Response.json({
      runs: older
        ? []
        : failures.map((id) => ({
            id,
            label: id,
            state: "failed",
            reads: [],
            inputs: [],
            links: [],
          })),
      turnIds: older
        ? ["abc"]
        : messages.length > 1
          ? ["initial", "another", ...failures]
          : ["initial"],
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
  const files = {};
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
            failedId,
            locate: (id, trace) => jumps.push([id, trace]),
            dock: {
              surface: { layout },
              renderTabs: (render) =>
                createElement(
                  "aside",
                  null,
                  render(layout.tabs.guide),
                  render(layout.tabs.guide),
                ),
            },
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
  // The delivery is on the server, but only the question is loaded here.
  main
    .querySelector('a[download="a.txt"]')
    .closest(".chat-summary-row")
    .querySelector("button")
    .click();
  main.querySelector('[title="定位消息"]').click();
  assert.deepEqual(jumps, [
    ["abc", true],
    ["q", false],
  ]);
  await show("a", true);
  assert.equal(requests.length, 3);
  await show("a", false);
  assert.ok(requests.every((x) => x.signal.aborted));
  await show("a", true);
  assert.equal(requests.length, 3);
  messages.push({ role: "assistant", id: "another", content: "新增回复" });
  await show("a", true);
  assert.deepEqual(
    requests.slice(3).map((x) => x.path),
    ["/api/chat/sessions/a/overview"],
  );
  assert.equal(main.querySelectorAll('a[download="a.txt"]').length, 2);
  await show("b", true);
  assert.equal(requests.length, 7);
  assert.equal(main.querySelectorAll('a[download="a.txt"]').length, 0);
  assert.equal(main.querySelectorAll('a[download="b.txt"]').length, 2);
  // A failed turn in another tab leaves the committed messages unchanged.
  failedId = "另一页的任务";
  failures.push(failedId);
  await show("b", true);
  assert.match(main.textContent, /另一页的任务失败/);
  await show("b", false);
  await show("b", true);
  assert.deepEqual(
    requests.slice(7).map((x) => x.path),
    ["/api/chat/sessions/b/overview"],
  );
  // The sending tab already marked the next failure as seen. Neither the
  // unread list nor the committed messages will change in this tab.
  await show("b", false);
  failures.push("另一页已读");
  const resume = () =>
    act(async () => {
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
  await resume();
  assert.equal(requests.length, 8);
  await show("b", true);
  assert.match(main.textContent, /另一页已读失败/);
  failures.push("固定期间已读");
  await resume();
  assert.match(main.textContent, /固定期间已读失败/);
  assert.deepEqual(
    requests.slice(8).map((x) => x.path),
    Array(2).fill("/api/chat/sessions/b/overview"),
  );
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
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ runs: [], outputs: [], nextCursor: null }),
  );
  async function render(expanded) {
    await act(async () =>
      root.render(
        createElement(ChatPlugins, {
          toolbar,
          sessionId: "a".repeat(24),
          messages: [],
          files: {},
          overview: {
            dock: {
              surface: { layout: { ...layout, expanded } },
              renderTabs: (render) => render(layout.tabs.summary),
            },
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
  const first = "1".repeat(24),
    second = "2".repeat(24);
  const dock = { store: {}, surface: { layout: { tabs: {} } } };
  const branch = { id: first, inherited: 0 };
  let sides;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path, init) => {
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
    sides = useSideChats(parent, dock, { current: null });
    return id
      ? createElement(SideThread, {
          key: id,
          side: { id, inherited: 0 },
          sides,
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
  assert.equal(main.querySelector("textarea").value, "请调整以上方案，");
  const draft = "请保留周三下午的例会";
  await act(() => sides.drafts.set({ [first]: draft }));
  await act(() => revise.click());
  assert.equal(main.querySelector("textarea").value, draft);
  await show(parent, null);
  assert.equal(await show(parent, first), draft);
  assert.equal(await show("b".repeat(24), second), "");
  assert.equal(await show(parent, first), draft);
  await show(parent, null);
  vi.stubGlobal("confirm", () => true);
  await act(() => sides.remove(branch));
  assert.equal(await show(parent, first), "");
});

test("文件插件和另一个插槽共享资源，保存发布新值，最后一个持有者释放请求", async (t) => {
  const { root, toolbar, main, unmount } = mount(t);
  const host = createChatHost();
  disposeHost(t, host, unmount);

  const url = "/api/chat/artifacts/abc/" + encodeURIComponent("表格.xlsx");
  const address = artifactAddress(url);
  const requests = [];
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (path, init) => {
      requests.push({ path, ...init });
      return init.method === "PUT"
        ? new Response(null, { status: 204 })
        : new Response("A");
    });
  await host.ctx.plugin(dockPlugin);
  const files = host.ctx.plugin(filePlugin);
  await files;
  const source = host.ctx.resources.source(address);
  assert.equal(source.getSnapshot().status, "loading");
  assert.equal(fetch.mock.calls.length, 0);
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
      overview: {
        dock: {
          surface: { layout: { expanded: true } },
          renderTabs: (render) => render({ kind: "artifact" }),
        },
      },
      files: {
        renderFile(props) {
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
  await assert.rejects(save(address + "/versions/1", bytes), /文件地址无效/);
  await act(() => save(address, bytes));
  assert.equal(requests[1].path, url);
  assert.equal(requests[1].method, "PUT");
  assert.equal(toolbar.textContent, "B");
  assert.equal(main.textContent, "B");
  fetch.mockImplementation(async () => new Response(null, { status: 500 }));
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

test("文件资源拒绝无效路径，保留鉴权错误，取消读取后丢弃旧响应", async (t) => {
  const host = createChatHost();
  disposeHost(t, host);

  await host.ctx.plugin(dockPlugin);
  await host.ctx.plugin(filePlugin);
  const { resources } = host.ctx;
  const late = Promise.withResolvers();
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => late.promise);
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
  assert.equal(fetch.mock.calls.length, 0);
  stop();
  const source = resources.source("dsh-resource://chat-artifact/abc/test.pdf");
  const off = source.subscribe(() => {});
  off();
  assert.ok(fetch.mock.calls[0][1].signal.aborted);
  fetch.mockImplementation(async () =>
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
  const { root, toolbar, main, unmount } = mount(t);
  const host = createChatHost();
  disposeHost(t, host, unmount);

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
        // The real controller publishes a directory update during retain.
        if (changes.length === 1) list.set({ byId: { abc: {} } });
        return {
          binding: { session: { id } },
          release: () => changes.push("release"),
        };
      },
    });
  });
  assert.equal(main.textContent, "abc-");
  assert.deepEqual(changes, []);
  await act(() => host.observing.set(true));
  await act(async () => {
    list.set({ byId: { abc: {} } });
    list.set({ byId: { abc: {} } });
  });
  assert.equal(main.textContent, "abcabc");
  assert.equal(toolbar.textContent, "abcabc");
  await act(() => host.observing.set(false));
  assert.equal(main.textContent, "abc-");
  assert.deepEqual(changes, [["abc", "chatPage"], "release"]);
  await act(() => host.observing.set(true));
  await act(async () => {
    close();
  });
  assert.deepEqual(changes, [
    ["abc", "chatPage"],
    "release",
    ["abc", "chatPage"],
    "release",
  ]);
});

test("侧聊收到新回复时旧草案失效，保留新草案", async (t) => {
  const { root, main, toolbar } = mount(t);
  const id = "1".repeat(24);
  const run = {
    id: "b".repeat(32),
    state: "running",
    content: "改成六点",
    session: { id },
  };
  const proposal = (to) => ({
    kind: "board",
    state: "pending",
    date: beijingDate(),
    changes: [],
    cutoff: { from: "04:00", to },
  });
  let announce;
  const ctx = {
    get: (name) =>
      name === "connection"
        ? { generation: { subscribe: () => () => {} } }
        : ctx.sessions,
    sessions: {
      list: { getSnapshot: () => ({ byId: {} }), subscribe: () => () => {} },
    },
    remote: {
      $on(name, listener) {
        announce = listener;
        return () => {};
      },
    },
  };
  const messages = [
    {
      role: "assistant",
      id: "a".repeat(32),
      content: "调整到五点",
      proposal: proposal("05:00"),
    },
  ];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    if (path.includes("/runs?")) return Response.json(run);
    if (path.endsWith("/seen")) return new Response(null, { status: 204 });
    if (path.includes("?trace=1")) {
      const result = {
        userMessage: { role: "user", id: "q", content: run.content },
        assistantMessage: {
          role: "assistant",
          id: run.id,
          content: "调整到六点",
          proposal: proposal("06:00"),
        },
      };
      run.state = "complete";
      messages[0].proposal.state = "superseded";
      messages.push(result.userMessage, result.assistantMessage);
      announce({ type: "state", job: run });
      return Response.json(run);
    }
    return Response.json({ messages });
  });
  const page = createElement(ChatPlugins, {
    sessionId: "2".repeat(24),
    toolbar,
    files: {},
    messages: [],
    overview: {
      dock: {
        surface: { layout: { expanded: true, nodes: {} } },
        renderTabs: (render) => render({ kind: "side", contentId: id }),
      },
      sides: {
        items: [{ id, inherited: 0 }],
        drafts: createSnapshotStore({}),
        admissions: new Map(),
        host: { current: Promise.resolve(ctx) },
      },
    },
  });
  await act(async () => root.render(page));
  const log = main.querySelector(".side-log").textContent;
  assert.match(log, /调整到五点.*已失效.*调整到六点.*待确认/);
  assert.equal(log.match(/确认执行/g)?.length, 1);
  await act(async () => root.render(null));
  await act(async () => root.render(page));
  assert.equal(main.querySelector(".side-log").textContent, log);
});

test("侧聊恢复时回复已经入库，不再订阅同一轮", async (t) => {
  const { root, main } = mount(t);
  const run = { id: "a".repeat(32), state: "running", content: "刚刚提交" };
  const paths = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    paths.push(path);
    if (path.includes("/runs?")) return Response.json(run);
    if (path.includes("/runs/")) return new Response(null, { status: 404 });
    return Response.json({
      messages: [
        { role: "user", id: "q", content: run.content },
        { role: "assistant", id: run.id, content: "已保存" },
      ],
    });
  });
  await act(async () =>
    root.render(
      createElement(SideThread, {
        side: { id: "1".repeat(24), inherited: 0 },
        sides: {
          drafts: createSnapshotStore({}),
          admissions: new Map(),
          host: { current: null },
        },
      }),
    ),
  );
  assert.equal(paths.filter((path) => path.includes("?trace=1")).length, 0);
  assert.equal(main.querySelector(".side-log").textContent, "刚刚提交已保存");
});

test("侧聊受理期间卸载再打开，保留在途请求且不会重复发送", async (t) => {
  const { root, main } = mount(t);
  const id = "1".repeat(24);
  const dock = { store: {} };
  const gate = Promise.withResolvers();
  let sides,
    run,
    posts = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path, init) => {
    if (path.endsWith("/branches")) return Response.json([]);
    if (path.endsWith("/runs") && init.method === "POST") {
      posts++;
      const body = JSON.parse(init.body);
      run = {
        id: body.requestId,
        session: { id },
        content: body.content,
        state: "complete",
      };
      await gate.promise;
      init.signal.throwIfAborted();
      return Response.json(run);
    }
    if (path.includes("/runs?")) return Response.json(run ?? null);
    return Response.json({
      messages: run
        ? [{ id: run.id, role: "assistant", content: "已完成" }]
        : [],
    });
  });
  function Page({ open }) {
    sides = useSideChats("a".repeat(24), dock, { current: null });
    return open
      ? createElement(SideThread, { sides, side: { id, inherited: 0 } })
      : null;
  }
  const show = (open) =>
    act(async () => root.render(createElement(Page, { open })));
  await show(true);
  await act(() => sides.drafts.set({ [id]: "这条只发一次" }));
  await act(async () =>
    main
      .querySelector("form")
      .dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true }),
      ),
  );
  assert.equal(posts, 1);
  await show(false);
  await show(true);
  assert.equal(main.querySelector("button[type=submit]").disabled, true);
  await act(async () => gate.resolve());
  assert.equal(main.querySelector("textarea").value, "");
  assert.equal(main.querySelector(".side-log").textContent, "已完成");
  assert.equal(posts, 1);
});

test("卸载文件插件不会卸载右栏、摘要或侧聊标签", async (t) => {
  const host = createChatHost();
  disposeHost(t, host);
  const { ctx } = host;
  await ctx.plugin(dockPlugin);
  await ctx.plugin(summaryPlugin);
  const basePanels = ctx.slots.entries("chat.panels");
  assert.equal(basePanels.length, 2);
  const base = ctx.slots.entries("chat.tab");
  assert.equal(base.length, 2);
  const baseActions = ctx.slots.entries("chat.tab.actions");
  assert.equal(baseActions.length, 0);
  const files = ctx.plugin(filePlugin);
  await files;
  assert.equal(ctx.slots.entries("chat.tab").length, 3);
  assert.equal(ctx.slots.entries("chat.tab.actions").length, 1);
  await files.dispose();
  assert.deepEqual(ctx.slots.entries("chat.panels"), basePanels);
  assert.deepEqual(ctx.slots.entries("chat.tab"), base);
  assert.deepEqual(ctx.slots.entries("chat.tab.actions"), baseActions);
});

test("摘要列出会话文档", async (t) => {
  const { root, toolbar, main } = mount(t);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query.includes("min-width: 1280px"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const sessionId = "a".repeat(24);
  const doc = {
    id: "b".repeat(24),
    title: "写作稿",
    revision: 2,
    updatedAt: "2027-01-01T00:00:00.000Z",
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    const target = String(path);
    if (target === "/api/chat/sessions/" + sessionId + "/docs")
      return Response.json([doc]);
    if (target.includes("/overview"))
      return Response.json({ runs: [], outputs: [], nextCursor: null });
    if (target.endsWith("/originals")) return Response.json([]);
    return Response.json({});
  });
  const live = [];
  const stream = { subscribe: () => () => {}, snapshot: () => live };
  function Draft() {
    const dock = useDock("");
    const { layout } = dock.surface;
    return createElement(ChatPlugins, {
      sessionId,
      toolbar,
      messages: [],
      started: true,
      files: {},
      overview: {
        dock: {
          ...dock,
          renderTabs: (render) =>
            render(layout.tabs[layout.nodes[layout.activePaneId].activeTabId]),
        },
        stream,
        sides: { items: [] },
      },
    });
  }
  await act(async () => root.render(createElement(Draft)));
  const toggle = () => toolbar.querySelector("[data-summary-toggle]");
  await act(async () => toggle().click());
  assert.ok(main.querySelector(".chat-summary-aside"));
  await screen.findByText("写作稿");
  assert.ok(
    [...toolbar.querySelectorAll("button")].some(
      (node) => node.getAttribute("aria-label") === "会话文档",
    ),
  );
});

test("摘要加载完成且为空时隐藏入口，出现内容后恢复", async (t) => {
  const { root, toolbar, main } = mount(t);
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query.includes("min-width: 1280px"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const sessionId = "a".repeat(24);
  const doc = {
    id: "b".repeat(24),
    title: "写作稿",
    revision: 1,
    updatedAt: "2027-01-01T00:00:00.000Z",
  };
  let docs = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    const target = String(path);
    if (target === "/api/chat/sessions/" + sessionId + "/docs")
      return Response.json(docs);
    if (target.includes("/overview"))
      return Response.json({
        turnIds: [],
        runs: [],
        outputs: [],
        nextCursor: null,
      });
    if (target.endsWith("/originals")) return Response.json([]);
    return Response.json({});
  });
  const live = [];
  const stream = { subscribe: () => () => {}, snapshot: () => live };
  let dock;
  function Draft() {
    const current = useDock("");
    dock = current;
    const { layout } = current.surface;
    return createElement(ChatPlugins, {
      sessionId,
      toolbar,
      messages: [],
      started: true,
      files: {},
      overview: {
        dock: {
          ...current,
          renderTabs: (render) =>
            render(layout.tabs[layout.nodes[layout.activePaneId].activeTabId]),
        },
        stream,
        sides: { items: [] },
      },
    });
  }
  const button = () => toolbar.querySelector('button[aria-label="会话摘要"]');
  await act(async () => root.render(createElement(Draft)));
  assert.ok(button());
  await act(async () => button().click());
  await waitFor(() => assert.equal(button(), null));
  assert.equal(main.querySelector(".chat-summary-aside"), null);
  // A document created from the library updates the local index, so the entry returns.
  docs = [doc];
  await act(async () => dock.rememberDoc(doc));
  assert.ok(button());
  await act(async () => button().click());
  assert.ok(main.querySelector(".chat-summary-aside"));
  await screen.findByText("写作稿");
});
