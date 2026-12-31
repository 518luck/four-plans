import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { createElement } from "react";
import { act, render, renderHook, screen } from "@testing-library/react";
import App from "../src/App.tsx";
import { useWorkspaceResource } from "../src/workspaceRefresh.ts";

vi.mock("../src/WorkspaceChatInput.tsx", () => ({ default: () => null }));
vi.mock("../src/SettingsPage.tsx", () => ({ default: () => "当前是设置" }));
vi.mock("../src/StatisticsPanel.tsx", () => ({ default: () => "当前是统计" }));
vi.mock("../src/AiChatPage.tsx", () => ({ default: () => "当前是聊天" }));

test("只在使用看板的栏目自动刷新，离开停用，返回立即重新读取", async (t) => {
  const previous = location.href;
  t.onTestFinished(() => history.replaceState(null, "", previous));
  history.replaceState(null, "", "#settings");
  const loads = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (url === "/api/session")
      return Response.json({
        configured: true,
        user: { username: "测试", displayName: "", avatar: "", bio: "" },
      });
    if (url.startsWith("/api/board?")) {
      loads.push(url);
      return Response.json({ date: "2000-01-01", tags: [] });
    }
    return Response.json([]);
  });
  async function navigate(hash, text) {
    await act(async () => {
      history.replaceState(null, "", hash);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await screen.findByText(text, {}, { timeout: 5000 });
  }
  async function focus() {
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  render(createElement(App));
  await screen.findByText("当前是设置", {}, { timeout: 5000 });
  await focus();
  assert.equal(loads.length, 0);
  await navigate("#statistics", "当前是统计");
  assert.equal(loads.length, 1);
  await focus();
  assert.equal(loads.length, 2);
  await navigate("#chat", "当前是聊天");
  await focus();
  assert.equal(loads.length, 2);
  await navigate("#statistics", "当前是统计");
  assert.equal(loads.length, 3);
});

test("栏目只在打开时定时读取，保存后旧响应不能覆盖新值", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const pending = Promise.withResolvers();
  const read = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(["初始标签"]))
    .mockReturnValueOnce(pending.promise);
  const unauthorized = vi.fn();
  const { result, rerender } = renderHook(
    (active) => useWorkspaceResource(active, "/api/blog/tags", unauthorized),
    { initialProps: false },
  );
  vi.advanceTimersByTime(30_000);
  assert.equal(read.mock.calls.length, 0);
  await act(async () => {
    rerender(true);
  });
  assert.deepEqual(result.current.data, ["初始标签"]);
  await act(async () => vi.advanceTimersByTime(30_000));
  assert.equal(read.mock.calls.length, 2);
  await act(async () => {
    result.current.saved(["新标签"]);
    pending.resolve(Response.json(["旧标签"]));
    await pending.promise;
  });
  assert.deepEqual(result.current.data, ["新标签"]);
  rerender(false);
  vi.advanceTimersByTime(30_000);
  assert.equal(read.mock.calls.length, 2);
});
