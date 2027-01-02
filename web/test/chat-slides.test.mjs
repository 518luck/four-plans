import { afterEach, expect, test, vi } from "vitest";
import { createElement, act } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createDock, keepsTabMounted } from "../src/chatDock/dock.ts";
import {
  HostArtifactLibrary,
  hostArtifactsPlugin,
} from "../src/chatHostArtifacts/plugin";
import { HostArtifactFrame } from "../src/chatHostArtifacts/HostArtifactFrame";
import { HostArtifactTabTitle } from "../src/chatHostArtifacts/TabTitle";
import { resetOpenArtifactsStatus } from "../src/chatHostArtifacts/status";
import { docsPlugin } from "../src/chatDocs/plugin";
import { toast } from "../src/components/ui/toast";

const sessionA = "a".repeat(24);
const sessionB = "b".repeat(24);
const artifact = (n, title, sessionId = sessionA) => ({
  artifactId: "art_" + String(n).padStart(24, "0"),
  sessionId,
  type: "slides",
  title,
  createdAt: "2026-10-13T01:00:00.000Z",
  updatedAt: "2026-10-13T01:00:00.000Z",
});
const signedIn = {
  configured: true,
  available: true,
  signedIn: true,
  user: "owner",
};

afterEach(() => {
  resetOpenArtifactsStatus();
  localStorage.clear();
});

test("同会话多份幻灯片共用 DockKit 标签并按作品 ID 重开，会话之间隔离", () => {
  const one = createDock(sessionA);
  const first = artifact(1, "第一份");
  const second = artifact(2, "第二份");
  const tab1 = one.openHostArtifact(first);
  const tab2 = one.openHostArtifact(second);
  expect(tab1).not.toBe(tab2);
  const layout = one.store.getSnapshot().bySession[sessionA].layout;
  expect(
    Object.values(layout.tabs)
      .filter((tab) => tab.kind === "slides")
      .map((tab) => tab.contentId),
  ).toEqual([first.artifactId, second.artifactId]);
  expect(one.openHostArtifact(first)).toBe(tab1);
  expect(one.artifactIndex.getSnapshot()).toHaveLength(2);
  one.rememberArtifact({ ...second, title: "改过的标题" });
  expect(
    one.artifactIndex
      .getSnapshot()
      .find((item) => item.artifactId === second.artifactId).title,
  ).toBe("改过的标题");

  const two = createDock(sessionB);
  expect(
    Object.values(two.store.getSnapshot().bySession[sessionB].layout.tabs),
  ).toHaveLength(0);
  two.openHostArtifact(artifact(3, "另一个会话", sessionB));
  expect(
    Object.values(
      one.store.getSnapshot().bySession[sessionA].layout.tabs,
    ).filter((tab) => tab.kind === "slides"),
  ).toHaveLength(2);
});

test("三类作品共用一个标签渲染器，并在切换标签后保留编辑器", () => {
  const registered = [];
  hostArtifactsPlugin.apply({
    slots: {
      register(definition) {
        registered.push(definition);
      },
    },
  });
  expect(registered).toEqual([
    expect.objectContaining({ name: "chat.tab", id: "host-artifacts" }),
  ]);
  expect(keepsTabMounted({ kind: "slides" }, false)).toBe(true);
  expect(keepsTabMounted({ kind: "design" }, false)).toBe(true);
  expect(keepsTabMounted({ kind: "sheets" }, false)).toBe(true);
  expect(keepsTabMounted({ kind: "doc" }, false)).toBe(true);
  expect(keepsTabMounted({ kind: "artifact" }, false)).toBe(false);
  expect(keepsTabMounted({ kind: "artifact" }, true)).toBe(true);
});

test("＋ 目录列出此会话的作品并可按作品 ID 重开", async () => {
  const slides = [artifact(1, "第一份"), artifact(2, "第二份")];
  const fetchMock = vi.fn(async (url) => {
    if (url === "/api/open-artifacts") return Response.json(signedIn);
    if (url.endsWith(`/sessions/${sessionA}/host-artifacts`))
      return Response.json({ artifacts: slides });
    throw new Error("unexpected request " + url);
  });
  vi.stubGlobal("fetch", fetchMock);
  const dock = createDock(sessionA);
  const library = dock.open("docs", "文档", "/docs");
  render(
    createElement(HostArtifactLibrary, {
      sessionId: sessionA,
      dock,
      library,
      editing: false,
    }),
  );
  await screen.findByRole("button", { name: /幻灯片/ });
  await screen.findByText("此会话的作品");
  fireEvent.click(screen.getByRole("button", { name: "第一份" }));
  const layout = dock.store.getSnapshot().bySession[sessionA].layout;
  expect(layout.tabs[library]).toBeUndefined();
  expect(
    Object.values(layout.tabs).find((tab) => tab.kind === "slides").contentId,
  ).toBe(slides[0].artifactId);
  expect(fetchMock).toHaveBeenCalledWith(
    `/api/chat/sessions/${sessionA}/host-artifacts`,
    expect.anything(),
  );
});

test("同一会话可创建多份幻灯片，每次都按新作品 ID 打开标签", async () => {
  let created = 0;
  const adds = [artifact(11, "新幻灯片一"), artifact(12, "新幻灯片二")];
  const fetchMock = vi.fn(async (url, options = {}) => {
    if (url === "/api/open-artifacts") return Response.json(signedIn);
    if (url.endsWith("/host-artifacts") && !options.method)
      return Response.json({ artifacts: [] });
    if (options.method === "POST") {
      expect(JSON.parse(options.body)).toEqual({ type: "slides" });
      return Response.json({ artifact: adds[created++] }, { status: 201 });
    }
    throw new Error("unexpected request " + url);
  });
  vi.stubGlobal("fetch", fetchMock);
  const dock = createDock(sessionA);
  const library = dock.open("docs", "文档", "/docs");
  render(
    createElement(HostArtifactLibrary, {
      sessionId: sessionA,
      dock,
      library,
      editing: false,
    }),
  );
  const button = await screen.findByRole("button", { name: "幻灯片" });
  fireEvent.click(button);
  await waitFor(() => expect(created).toBe(1));
  fireEvent.click(screen.getByRole("button", { name: "幻灯片" }));
  await waitFor(() => expect(created).toBe(2));
  const tabs = Object.values(
    dock.store.getSnapshot().bySession[sessionA].layout.tabs,
  ).filter((tab) => tab.kind === "slides");
  expect(tabs.map((tab) => tab.contentId).sort()).toEqual(
    adds.map((item) => item.artifactId).sort(),
  );
  expect(
    fetchMock.mock.calls.filter(([, options]) => options?.method === "POST"),
  ).toHaveLength(2);
});

test("未配置时仍显示创作入口并在点击后用 Toast 提示，不读取作品列表；未登录时提供 Host 登录页", async () => {
  const notify = vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  const unconfigured = vi.fn(async (url) => {
    if (url === "/api/open-artifacts")
      return Response.json({
        configured: false,
        available: false,
        signedIn: false,
        user: null,
      });
    throw new Error("unexpected request " + url);
  });
  vi.stubGlobal("fetch", unconfigured);
  const dock = createDock(sessionA);
  const first = render(
    createElement(HostArtifactLibrary, {
      sessionId: sessionA,
      dock,
      library: "library",
      editing: false,
    }),
  );
  await waitFor(() =>
    expect(unconfigured).toHaveBeenCalledWith(
      "/api/open-artifacts",
      expect.anything(),
    ),
  );
  expect(screen.getByRole("button", { name: "设计" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "幻灯片" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "电子表格" })).toBeTruthy();
  expect(
    unconfigured.mock.calls.filter(([url]) => url === "/api/open-artifacts"),
  ).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "幻灯片" }));
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error", title: "作品服务尚未配置" }),
  );
  expect(screen.queryByRole("alert")).toBeNull();
  expect(
    unconfigured.mock.calls.filter(([url]) => url === "/api/open-artifacts"),
  ).toHaveLength(1);
  first.unmount();

  resetOpenArtifactsStatus();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (url === "/api/open-artifacts")
        return Response.json({
          configured: true,
          available: true,
          signedIn: false,
          user: null,
        });
      throw new Error("unexpected request " + url);
    }),
  );
  const open = vi.fn();
  vi.stubGlobal("open", open);
  render(
    createElement(HostArtifactLibrary, {
      sessionId: sessionA,
      dock: createDock(sessionB),
      library: "library",
      editing: false,
    }),
  );
  const login = await screen.findByRole("button", {
    name: "登录后使用设计、幻灯片和表格",
  });
  expect(screen.getByRole("button", { name: "设计" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "幻灯片" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "电子表格" })).toBeTruthy();
  fireEvent.click(login);
  expect(open).toHaveBeenCalledWith(
    expect.stringMatching(/^\/auth\/sign-in\?return_to=/),
    "_blank",
    "noopener",
  );
});

test("文档目录始终按 2×2 顺序显示文档、设计、幻灯片和电子表格", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (url === "/api/open-artifacts")
        return Response.json({
          configured: false,
          available: false,
          signedIn: false,
          user: null,
        });
      throw new Error("unexpected request " + url);
    }),
  );
  let DocTab;
  docsPlugin.apply({
    slots: {
      register(meta, component) {
        if (meta.name === "chat.tab" && meta.id === "docs") DocTab = component;
      },
    },
  });
  const dock = createDock(sessionA);
  render(
    createElement(DocTab, {
      sessionId: sessionA,
      tab: { kind: "docs", id: "library" },
      overview: { dock },
      messages: [],
      files: { editing: false, show: () => {} },
    }),
  );
  const doc = await screen.findByRole("button", { name: "文档" });
  const grid = doc.parentElement.parentElement;
  expect(
    [...grid.querySelectorAll("button")].map((button) =>
      button.textContent.trim(),
    ),
  ).toEqual(["文档", "设计", "幻灯片", "电子表格"]);
});

test("作品页只在已登录且可用时加载 /a/<id>，标题变更安全回写并更新标签", async () => {
  const write = artifact(20, "原题");
  const patches = [];
  const fetchMock = vi.fn(async (url, options = {}) => {
    if (url === "/api/open-artifacts") return Response.json(signedIn);
    if (options.method === "PATCH") {
      patches.push({ url, body: JSON.parse(options.body) });
      return Response.json({
        artifact: { ...write, ...JSON.parse(options.body) },
      });
    }
    throw new Error("unexpected request " + url);
  });
  vi.stubGlobal("fetch", fetchMock);
  const dock = createDock(sessionA);
  dock.rememberArtifact(write);
  const view = render(
    createElement(HostArtifactFrame, {
      artifactId: write.artifactId,
      type: "slides",
      sessionId: sessionA,
      dock,
    }),
  );
  const iframe = await waitFor(() => {
    const node = view.container.querySelector("iframe");
    expect(node).not.toBeNull();
    return node;
  });
  expect(iframe.getAttribute("src")).toBe("/a/" + write.artifactId);

  const source = {};
  Object.defineProperty(iframe, "contentWindow", {
    value: source,
    configurable: true,
  });
  const hello = (overrides = {}) => ({
    openArtifacts: "shell_hello",
    id: write.artifactId,
    title: "手动改的标题",
    type: "slides",
    ...overrides,
  });
  await act(async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: hello({ title: "恶意标题" }),
        origin: "https://evil.test",
        source,
      }),
    );
    window.dispatchEvent(
      new MessageEvent("message", {
        data: hello({ id: "art_ffffffffffffffffffffffff" }),
        origin: window.location.origin,
        source,
      }),
    );
  });
  expect(dock.artifactIndex.getSnapshot()[0].title).toBe("原题");
  expect(patches).toHaveLength(0);

  await act(async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: hello(),
        origin: window.location.origin,
        source,
      }),
    );
  });
  await waitFor(() =>
    expect(dock.artifactIndex.getSnapshot()[0].title).toBe("手动改的标题"),
  );
  await waitFor(() => expect(patches).toHaveLength(1));
  expect(patches[0]).toEqual({
    url: `/api/chat/sessions/${sessionA}/host-artifacts/${write.artifactId}`,
    body: { title: "手动改的标题" },
  });
  expect(
    render(
      createElement(HostArtifactTabTitle, {
        tab: { kind: "slides", contentId: write.artifactId, title: "原题" },
        dock,
      }),
    ).container.textContent,
  ).toContain("手动改的标题");
});
