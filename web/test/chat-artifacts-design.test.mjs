import { afterEach, expect, test, vi } from "vitest";
import { act, createElement } from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createDock } from "../src/chatDock/dock.ts";
import { Library } from "../src/chatDocs/plugin.tsx";
import {
  HostArtifactLibrary,
  hostArtifactsPlugin,
} from "../src/chatHostArtifacts/plugin";
import { resetOpenArtifactsStatus } from "../src/chatHostArtifacts/status";
import { toast } from "../src/components/ui/toast";

const sessionId = "c".repeat(24);
const signedIn = {
  configured: true,
  available: true,
  signedIn: true,
  user: "Owner",
};
afterEach(() => {
  resetOpenArtifactsStatus();
  localStorage.clear();
});

test.each([
  ["design", "设计"],
  ["sheets", "电子表格"],
  ["slides", "幻灯片"],
])("%s 用同一目录创建、重开，并加载可编辑地址", async (type, label) => {
  const dock = createDock(sessionId);
  const artifact = {
    artifactId: "art_1234567890abcdef",
    type,
    sessionId,
    title: "测试" + label,
    createdAt: "2026",
    updatedAt: "2026",
  };
  const list = [];
  const mock = vi.fn(async (url, options = {}) => {
    if (url === "/api/open-artifacts") return Response.json(signedIn);
    expect(url).toBe("/api/chat/sessions/" + sessionId + "/host-artifacts");
    if (options.method === "POST") {
      expect(JSON.parse(options.body)).toEqual({ type });
      list.push(artifact);
      return Response.json({ artifact }, { status: 201 });
    }
    return Response.json({ artifacts: list });
  });
  vi.stubGlobal("fetch", mock);
  const library = () =>
    render(
      createElement(HostArtifactLibrary, {
        sessionId,
        dock,
        library: dock.documents(),
        editing: false,
      }),
    );
  const view = library();
  fireEvent.click(await screen.findByRole("button", { name: label }));
  const tabs = () =>
    Object.values(
      dock.store.getSnapshot().bySession[sessionId].layout.tabs,
    ).filter((t) => t.kind === type);
  await waitFor(() => expect(tabs()).toHaveLength(1));
  view.unmount();
  const tab = tabs()[0];
  dock.intents.closeTab(tab.id);
  dock.artifactIndex.set([]);
  library();
  fireEvent.click(await screen.findByRole("button", { name: artifact.title }));
  expect(tabs()[0].contentId).toBe(artifact.artifactId);
  expect(list).toHaveLength(1);
  let Tab;
  hostArtifactsPlugin.apply({
    slots: {
      register(_, component) {
        Tab = component;
      },
    },
  });
  const editor = render(
    createElement(Tab, { sessionId, tab: tabs()[0], overview: { dock } }),
  );
  expect((await screen.findByTitle("作品编辑器")).getAttribute("src")).toBe(
    "/a/" + artifact.artifactId,
  );
  editor.rerender(
    createElement(Tab, {
      sessionId,
      tab: { ...tab, contentId: "bad" },
      overview: { dock },
    }),
  );
  expect(screen.queryByTitle("作品编辑器")).toBeNull();
});

test("作品列表请求失败可重试，创建时失去登录会显示登录入口", async () => {
  let attempts = 0,
    logged = true;
  const notify = vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  const close = vi.spyOn(toast, "close").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, options = {}) => {
      if (url === "/api/open-artifacts")
        return Response.json({ ...signedIn, signedIn: logged });
      if (options.method === "POST") {
        logged = false;
        return Response.json(
          { error: "请登录", code: "open_artifacts_login_required" },
          { status: 401 },
        );
      }
      if (!attempts++)
        return Response.json({ error: "目录出错" }, { status: 502 });
      return Response.json({ artifacts: [] });
    }),
  );
  const dock = createDock(sessionId);
  render(
    createElement(HostArtifactLibrary, {
      sessionId,
      dock,
      library: dock.documents(),
      editing: false,
    }),
  );
  await waitFor(() =>
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "error", title: "目录出错" }),
    ),
  );
  const listNotice = notify.mock.calls.find(
    ([notice]) => notice.title === "目录出错",
  )?.[0];
  expect(listNotice.actionProps.children).toBe("重试");
  expect(screen.queryByRole("alert")).toBeNull();
  await act(async () => listNotice.actionProps.onClick());
  expect(close).toHaveBeenCalledWith("toast-id");
  await waitFor(() => expect(attempts).toBe(2));
  fireEvent.click(screen.getByRole("button", { name: "设计" }));
  await screen.findByRole("button", { name: /登录后/ });
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error", title: "请登录" }),
  );
  expect(screen.getByRole("button", { name: "设计" })).toBeTruthy();
});

test("输出按最新在前列出会话文件，重名取最新版本，点击打开文件标签", async () => {
  const sessionId = "c".repeat(24);
  const dock = createDock(sessionId);
  const show = vi.fn();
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
      throw new Error("unexpected " + url);
    }),
  );
  const first = "1".repeat(24);
  const second = "2".repeat(24);
  const link = (id, name) =>
    "[" +
    name +
    "](/api/chat/artifacts/" +
    id +
    "/" +
    encodeURIComponent(name) +
    ")";
  const messages = [
    {
      id: first,
      role: "assistant",
      content:
        link(first, "读书会执行单.docx") + "\n" + link(first, "预算表.xlsx"),
    },
    {
      id: second,
      role: "assistant",
      content:
        link(second, "读书会活动演示.pptx") +
        "\n" +
        link(second, "预算表.xlsx"),
    },
  ];
  render(
    createElement(Library, {
      sessionId,
      dock,
      library: dock.documents(),
      editing: false,
      messages,
      files: { show },
    }),
  );
  const list = screen.getByRole("region", { name: "输出" });
  const buttons = within(list).getAllByRole("button");
  expect(buttons.map((button) => button.textContent)).toEqual([
    "预算表.xlsx",
    "读书会活动演示.pptx",
    "读书会执行单.docx",
  ]);
  fireEvent.click(buttons[0]);
  expect(show).toHaveBeenCalledTimes(1);
  expect(show).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "预算表.xlsx",
      format: "xlsx",
      url:
        "/api/chat/artifacts/" +
        second +
        "/" +
        encodeURIComponent("预算表.xlsx"),
    }),
  );
});

test("对话提交后重新读取本会话的作品列表", async () => {
  const sessionId = "c".repeat(24);
  const dock = createDock(sessionId);
  let lists = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (url === "/api/open-artifacts") return Response.json(signedIn);
      expect(url).toBe("/api/chat/sessions/" + sessionId + "/host-artifacts");
      lists++;
      return Response.json({ artifacts: [] });
    }),
  );
  const props = {
    sessionId,
    dock,
    library: dock.documents(),
    editing: false,
  };
  const view = render(
    createElement(HostArtifactLibrary, { ...props, refreshKey: "m1" }),
  );
  await waitFor(() => expect(lists).toBe(1));
  view.rerender(
    createElement(HostArtifactLibrary, { ...props, refreshKey: "m2" }),
  );
  await waitFor(() => expect(lists).toBe(2));
});
