import assert from "node:assert/strict";
import { act, createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { test, vi } from "vitest";
import AiChatPage from "../src/AiChatPage.tsx";

// 面板几何留给浏览器验收；这里只核对面板展开状态与顶栏标签的增减。
vi.mock("../src/chatDock/Panel.tsx", async () => {
  const { createElement } = await import("react");
  return {
    default: ({ dock, closing, motion, toolbarSlot, toolbarHost }) => {
      const { layout } = dock.surface;
      return createElement(
        "aside",
        {
          className: "chat-dock",
          "data-open": layout.expanded,
          "data-full": layout.mode === "fullscreen",
          "data-closing": closing || undefined,
          "data-motion": motion ?? undefined,
          "aria-hidden": closing || undefined,
          inert: closing,
        },
        createElement("span", {
          key: "slot",
          className: "chat-dock-toolbar",
          ref: toolbarHost,
          "data-toolbar-slot": toolbarSlot ? "true" : undefined,
        }),
        createElement(
          "button",
          { key: "collapse", onClick: dock.collapse },
          "收起面板",
        ),
      );
    },
  };
});

function mountChat(t, { reduced = false, messages = [] } = {}) {
  vi.stubGlobal("matchMedia", (query) => ({
    matches:
      query.includes("min-width: 1051px") ||
      (reduced && query.includes("prefers-reduced-motion")),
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
  await waitFor(() =>
    assert.ok(document.querySelector('.chat-dock[data-open="true"]')),
  );
  assert.equal(screen.queryByRole("tab", { name: "对话" }), null);
  assert.equal(screen.queryByRole("tab", { name: "轨迹" }), null);
  // 展开后文档开关让位给面板顶栏的收起按钮，摘要入口移进面板顶条。
  assert.equal(screen.queryByRole("button", { name: "会话文档" }), null);
  await waitFor(() =>
    assert.ok(document.querySelector('.chat-dock [aria-label="会话摘要"]')),
  );
  assert.equal(
    document.querySelector(".ai-chat-toolbar [aria-label='会话摘要']"),
    null,
  );

  fireEvent.click(screen.getByRole("button", { name: "收起面板" }));
  await waitFor(() => assert.ok(screen.getByRole("tab", { name: "对话" })));
  assert.ok(screen.getByRole("tab", { name: "轨迹" }));
  await waitFor(() =>
    assert.ok(
      document.querySelector('.ai-chat-toolbar [aria-label="会话摘要"]'),
    ),
  );
  assert.equal(
    document.querySelector(".chat-dock [aria-label='会话摘要']"),
    null,
  );
  const back = await screen.findByRole("button", { name: "会话文档" });
  assert.equal(back.getAttribute("title"), "会话文档");
  assert.equal(back.getAttribute("aria-expanded"), "false");
});

test("右侧面板收起时先播放退出动画再卸载，重新展开会取消退出", async (t) => {
  mountChat(t);
  fireEvent.click(await screen.findByRole("button", { name: "会话文档" }));
  await waitFor(() =>
    assert.ok(document.querySelector('.chat-dock[data-open="true"]')),
  );
  const opened = document.querySelector(".chat-dock");
  assert.equal(opened.dataset.motion, "enter");
  assert.equal(opened.dataset.closing, undefined);

  fireEvent.click(screen.getByRole("button", { name: "收起面板" }));
  const closing = document.querySelector(".chat-dock");
  assert.ok(closing);
  assert.equal(closing.dataset.open, "false");
  assert.equal(closing.dataset.closing, "true");
  assert.equal(closing.dataset.motion, "exit");
  assert.equal(closing.getAttribute("aria-hidden"), "true");
  assert.equal(closing.inert, true);
  // 退出期间仍保留摘要入口的位置，面板按钮不能移到它下面。
  assert.equal(
    closing.querySelector("[data-toolbar-slot]").dataset.toolbarSlot,
    "true",
  );
  assert.ok(screen.getByRole("tab", { name: "对话" }));

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
  assert.equal(document.querySelector(".chat-dock"), null);
  fireEvent.click(await screen.findByRole("button", { name: "会话文档" }));
  await waitFor(() =>
    assert.ok(document.querySelector('.chat-dock[data-open="true"]')),
  );
  assert.equal(document.querySelector(".chat-dock").dataset.motion, "enter");
});

test("减少动态效果时右侧面板立即开关，不保留退出节点", async (t) => {
  mountChat(t, { reduced: true });
  fireEvent.click(await screen.findByRole("button", { name: "会话文档" }));
  await waitFor(() =>
    assert.ok(document.querySelector('.chat-dock[data-open="true"]')),
  );
  assert.equal(document.querySelector(".chat-dock").dataset.motion, undefined);
  fireEvent.click(screen.getByRole("button", { name: "收起面板" }));
  assert.equal(document.querySelector(".chat-dock"), null);
  assert.ok(screen.getByRole("tab", { name: "对话" }));
});
