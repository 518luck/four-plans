import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { test, vi } from "vitest";
import AiChatPage from "../src/AiChatPage.tsx";
import { createDock } from "../src/chatDock/dock.ts";
import Panel from "../src/chatDock/Panel.tsx";
import { DockTabLabel } from "../src/chatDock/TabLabel.tsx";

function mountChat(t, { messages = [], reducedMotion = false } = {}) {
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query.includes("min-width: 1051px") && !reducedMotion,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  localStorage.clear();
  t.onTestFinished(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  const now = "2027-01-01T00:00:00.000Z";
  const provider = {
    id: "test",
    name: "Test",
    protocol: "openai",
    defaultModel: "deepseek-flash",
    models: [{ id: "deepseek-flash" }],
  };
  const session = {
    id: "a".repeat(24),
    space: "chat",
    title: "布局测试",
    pinned: false,
    persona: "",
    providerId: "test",
    model: "deepseek-flash",
    includeContext: true,
    createdAt: now,
    updatedAt: now,
  };
  sessionStorage.setItem("chat:selection:test", session.id);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const path = String(url);
    if (path.startsWith("/api/chat/sessions?"))
      return Response.json({ sessions: [session], nextCursor: null });
    if (path === "/api/chat/sessions/" + session.id)
      return Response.json({ session, messages });
    if (path.endsWith("/branches")) return Response.json({ branches: [] });
    if (path.startsWith("/api/chat/runs"))
      return Response.json(path.includes("session=") ? null : []);
    return Response.json({});
  });
  render(
    createElement(AiChatPage, {
      username: "test",
      config: { available: [provider], settings: session, roles: [] },
      onMascotChange: () => {},
    }),
  );
  return { session };
}

test("右侧面板展开时隐藏对话与轨迹标签，收起后恢复", async (t) => {
  mountChat(t, {
    messages: [
      {
        id: "m1",
        role: "user",
        content: "问题",
        model: "deepseek-flash",
        createdAt: "2027-01-01T00:00:00.000Z",
      },
      {
        id: "m2",
        role: "assistant",
        content: "回答",
        model: "deepseek-flash",
        createdAt: "2027-01-01T00:00:00.000Z",
      },
    ],
  });
  const docButton = await screen.findByRole("button", { name: "会话文档" });
  await screen.findByRole("button", { name: "会话摘要" });
  await screen.findByRole("tab", { name: "对话" });
  assert.ok(screen.getByRole("tab", { name: "轨迹" }));
  assert.equal(document.querySelector(".chat-dock"), null);

  fireEvent.click(docButton);
  await screen.findByRole("complementary", { name: "会话面板" });
  assert.equal(screen.queryByRole("tab", { name: "对话" }), null);
  assert.equal(screen.queryByRole("tab", { name: "轨迹" }), null);
  assert.equal(screen.getByRole("button", { name: "会话文档" }), docButton);
  assert.equal(docButton.getAttribute("aria-expanded"), "true");
  assert.ok(document.querySelector('.ai-chat-toolbar [aria-label="会话摘要"]'));

  fireEvent.click(docButton);
  await waitFor(() => assert.ok(!document.querySelector(".chat-dock")));
  assert.ok(screen.getByRole("tab", { name: "对话" }));
  assert.ok(screen.getByRole("tab", { name: "轨迹" }));
  assert.ok(document.querySelector('.ai-chat-toolbar [aria-label="会话摘要"]'));
  const back = await screen.findByRole("button", { name: "会话文档" });
  assert.equal(back.getAttribute("title"), "会话文档");
  assert.equal(back.getAttribute("aria-expanded"), "false");
});

test("收起时立即恢复视图标签，缓动结束后只卸载右侧面板", async (t) => {
  mountChat(t);
  const toggle = await screen.findByRole("button", { name: "会话文档" });
  fireEvent.click(toggle);
  await screen.findByRole("button", { name: "会话摘要" });
  assert.ok(document.querySelector('.chat-dock[data-open="true"]'));

  fireEvent.click(toggle);
  const closing = document.querySelector(".chat-dock");
  assert.ok(closing);
  assert.equal(closing.dataset.open, "false");
  assert.equal(closing.dataset.closing, "true");
  // 面板还在收起时，视图标签已就位，按钮不随面板卸载。
  const tabs = screen.getByRole("tablist", { name: "会话视图" });
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.ok(document.querySelector('.ai-chat-toolbar [aria-label="会话摘要"]'));
  await waitFor(() => assert.ok(!document.querySelector(".chat-dock")));
  assert.equal(screen.getByRole("tablist", { name: "会话视图" }), tabs);
  assert.equal(screen.getByRole("button", { name: "会话文档" }), toggle);
  fireEvent.click(toggle);
  await screen.findByRole("complementary", { name: "会话面板" });
});

test("减少动态效果时收起面板直接恢复顶栏", async (t) => {
  mountChat(t, { reducedMotion: true });
  const toggle = await screen.findByRole("button", { name: "会话文档" });
  fireEvent.click(toggle);
  await screen.findByRole("complementary", { name: "会话面板" });
  fireEvent.click(toggle);
  assert.equal(document.querySelector(".chat-dock"), null);
  assert.ok(screen.getByRole("tablist", { name: "会话视图" }));
  assert.equal(screen.getByRole("button", { name: "会话文档" }), toggle);
});

test("标签标题在悬停提示中显示完整内容", async (t) => {
  const title = "城市读书会活动执行单.docx";
  render(createElement(DockTabLabel, { title }));
  const hit = document.querySelector(".dock-tab-hit");
  assert.ok(hit);
  assert.equal(
    document.querySelector(".dock-tab-hit-text")?.textContent,
    title,
  );
  fireEvent.mouseEnter(hit);
  fireEvent.mouseMove(hit);
  await waitFor(() =>
    assert.equal(
      document.querySelector('[data-slot="tooltip-content"]')?.textContent,
      title,
    ),
  );
});

test("面板摘要标签提示完整标题", async (t) => {
  localStorage.clear();
  t.onTestFinished(() => localStorage.clear());
  const dock = createDock("test");
  dock.summary();
  const surface = dock.store.getSnapshot().bySession.test;
  render(
    createElement(Panel, {
      dock: { ...dock, surface },
      renderTab: () => null,
      editing: false,
    }),
  );
  const tab = await screen.findByRole("tab", { name: /摘要/ });
  const hit = tab.querySelector(".dock-tab-hit");
  assert.ok(hit);
  assert.equal(tab.querySelector(".dock-tab-hit-text")?.textContent, "摘要");
  fireEvent.focus(hit);
  await waitFor(() =>
    assert.equal(
      document.querySelector('[data-slot="tooltip-content"]')?.textContent,
      "摘要",
    ),
  );
});

test("文档标签保留图标和菜单，并提示完整标题", async (t) => {
  const title = "城市读书会活动执行单";
  localStorage.clear();
  t.onTestFinished(() => localStorage.clear());
  const dock = createDock("test-doc");
  dock.openDoc({
    id: "d".repeat(24),
    title,
    revision: 1,
    updatedAt: "2027-01-01T00:00:00.000Z",
  });
  const surface = dock.store.getSnapshot().bySession["test-doc"];
  render(
    createElement(Panel, {
      dock: { ...dock, surface },
      renderTab: () => null,
      editing: false,
    }),
  );
  const tab = await screen.findByRole("tab", { name: new RegExp(title) });
  assert.ok(tab.querySelector(".dock-tab-hit svg"));
  assert.ok(tab.querySelector('button[aria-label="文档标签菜单"]'));
  const hit = tab.querySelector(".dock-tab-hit");
  fireEvent.focus(hit);
  await waitFor(() =>
    assert.equal(
      document.querySelector('[data-slot="tooltip-content"]')?.textContent,
      title,
    ),
  );
});
