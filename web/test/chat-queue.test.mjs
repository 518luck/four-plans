import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { test, vi } from "vitest";
import AiChatPage from "../src/AiChatPage.tsx";
import * as runs from "../src/chatRuns.ts";

vi.mock("../src/chatPlugins/ChatPlugins.tsx", () => ({
  ChatPlugins: () => null,
}));

test("普通聊天回复中可以换模型和调整追问强度，保留草稿和当前生成", async (t) => {
  const provider = {
    id: "test",
    name: "Test",
    protocol: "openai",
    models: [{ id: "deepseek-flash" }, { id: "o3" }],
  };
  const session = {
    id: "a".repeat(24),
    space: "chat",
    title: "排队测试",
    providerId: provider.id,
    model: "deepseek-flash",
  };
  const job = {
    id: "b".repeat(32),
    state: "running",
    startedAt: Date.now(),
    content: "第一问",
    session,
  };
  runs.lastChat("test", session.id);
  t.onTestFinished(() => runs.lastChat("test", null));
  vi.spyOn(runs, "restoreChatRun").mockResolvedValue({
    job,
    loaded: { session, messages: [] },
    follow: true,
  });
  const follow = vi.spyOn(runs, "followRun").mockImplementation(
    (_, __, signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  );
  const requestId = "c".repeat(32);
  vi.spyOn(runs, "newRequestId").mockReturnValue(requestId);
  const writes = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, { method, body }) => {
      if (url.startsWith("/api/chat/sessions?"))
        return Response.json({ sessions: [session] });
      if (!body) return Response.json([]);
      const data = JSON.parse(body);
      writes.push([method, url, data]);
      if (method === "PATCH") return Response.json({ ...session, ...data });
      return Response.json([{ id: data.requestId, content: data.content }]);
    },
  );
  render(
    createElement(AiChatPage, {
      username: "test",
      config: { available: [provider], settings: session, roles: [] },
      onMascotChange: () => {},
    }),
  );
  const input = await screen.findByPlaceholderText("排队发送追问");
  const picker = screen.getByRole("button", { name: /思考强度：/ });
  fireEvent.change(input, { target: { value: "追问" } });
  assert.equal(picker.disabled, false);
  fireEvent.click(picker);
  fireEvent.click(await screen.findByRole("button", { name: "选择模型" }));
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "o3" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "o3，思考强度：轻度" }),
  );
  const slider = await screen.findByLabelText("思考强度");
  fireEvent.keyDown(slider, { key: "End" });
  fireEvent.keyDown(slider, { key: "Escape" });
  assert.equal(input.value, "追问");
  fireEvent.click(screen.getByRole("button", { name: "加入队列" }));
  await screen.findByRole("button", { name: "停止生成" });
  assert.equal(follow.mock.calls.length, 1);
  assert.equal(follow.mock.calls[0][2].aborted, false);
  assert.deepEqual(writes, [
    [
      "PATCH",
      "/api/chat/sessions/" + session.id,
      { providerId: provider.id, model: "o3" },
    ],
    [
      "POST",
      "/api/chat/runs/queue/" + session.id,
      {
        requestId,
        content: "追问",
        providerId: provider.id,
        model: "o3",
        reasoningEffort: "high",
      },
    ],
  ]);
});
