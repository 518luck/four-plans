import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { test, vi } from "vitest";
import AiChatPage from "../src/AiChatPage.tsx";

// 面板几何留给浏览器验收；这里只核对面板展开状态与顶栏标签的增减。
vi.mock("../src/chatDock/Panel.tsx", async () => {
  const { createElement } = await import("react");
  return {
    default: ({ dock }) => {
      const { layout } = dock.surface;
      return createElement("aside", {
        className: "chat-dock",
        "data-open": layout.expanded,
        "data-full": layout.mode === "fullscreen",
      });
    },
  };
});

test("右侧面板展开时隐藏对话与轨迹标签，收起后恢复", async (t) => {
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
  const messages = [
    {
      id: "m1",
      role: "user",
      content: "问题",
      model: "deepseek-flash",
      createdAt: now,
    },
    {
      id: "m2",
      role: "assistant",
      content: "回答",
      model: "deepseek-flash",
      createdAt: now,
    },
  ];
  sessionStorage.setItem("chat:selection:test", session.id);
  t.onTestFinished(() => sessionStorage.clear());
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
  const docButton = await screen.findByRole("button", { name: "会话文档" });
  await screen.findByRole("tab", { name: "对话" });
  assert.ok(screen.getByRole("tab", { name: "轨迹" }));
  assert.equal(document.querySelector(".chat-dock"), null);

  fireEvent.click(docButton);
  await waitFor(() =>
    assert.ok(document.querySelector('.chat-dock[data-open="true"]')),
  );
  assert.equal(screen.queryByRole("tab", { name: "对话" }), null);
  assert.equal(screen.queryByRole("tab", { name: "轨迹" }), null);
  assert.equal(docButton.getAttribute("title"), "收起侧边栏");
  assert.ok(screen.getByRole("button", { name: "会话摘要" }));

  fireEvent.click(docButton);
  await waitFor(() => assert.ok(screen.getByRole("tab", { name: "对话" })));
  assert.ok(screen.getByRole("tab", { name: "轨迹" }));
  assert.equal(docButton.getAttribute("title"), "会话文档");
});
