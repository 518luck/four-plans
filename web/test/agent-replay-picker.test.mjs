import assert from "node:assert/strict";
import { createElement } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { test, vi } from "vitest";
import AgentReplayPicker from "../src/AgentReplayPicker.tsx";

const sessions = "/api/chat/sessions";
const recent = sessions + "?space=chat";
const chat = (id) => ({
  id,
  title: "对话" + id,
  space: "chat",
  updatedAt: "2026-12-29T08:00:00.000Z",
  pinned: false,
});
const latest = {
  id: "reply",
  turn: 2,
  state: "complete",
  records: [{ kind: "user", text: "今天还有什么计划？" }],
};
const page = (runs, nextCursor = null) => Response.json({ runs, nextCursor });
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));

function picker(fetch, onUnauthorized = vi.fn()) {
  vi.stubGlobal("fetch", fetch);
  render(
    createElement(AgentReplayPicker, { onUnauthorized }, (run, answer) =>
      createElement("p", null, `回放 ${run.id} · ${answer ?? "仅轨迹"}`),
    ),
  );
}

test("主动选择普通聊天后读取最新轮，按回复 ID 关联答案，翻页保留选择", async () => {
  const requests = [];
  picker(async (url) => {
    requests.push(url);
    if (url === recent)
      return Response.json({ sessions: [chat("A")], nextCursor: "more" });
    if (url === recent + "&cursor=more")
      return Response.json({ sessions: [chat("B")], nextCursor: null });
    if (url === sessions + "/B/trajectory") return page([latest], "a/b");
    if (url === sessions + "/B/trajectory?before=a%2Fb")
      return page([{ id: "old", turn: 1, state: "complete", records: [] }]);
    if (url === sessions + "/B")
      return Response.json({
        messages: [
          { id: "reply", role: "assistant", content: "保存的回答" },
          { id: "old", role: "assistant", content: "早先的回答" },
        ],
      });
    throw new Error(url);
  });
  await screen.findByText("对话A");
  click("加载更多聊天");
  await screen.findByText("对话B");
  assert.deepEqual(requests, [recent, recent + "&cursor=more"]);
  click(/对话B/);
  await screen.findByText("回放 reply · 保存的回答");
  const select = screen.getByRole("combobox", { name: "选择回放轮次" });
  assert.match(select.textContent, /第 2 轮.*已完成.*今天还有什么计划/);
  click("更早轮次");
  await waitFor(() => assert.ok(!screen.queryByText("更早轮次")));
  assert.match(select.textContent, /第 2 轮/);
  fireEvent.mouseDown(select, { button: 0 });
  const old = await screen.findByRole("option", { name: /第 1 轮/ });
  fireEvent.pointerDown(old);
  fireEvent.click(old);
  await screen.findByText("早先的回答");
  assert.ok(screen.getByText(/本轮未记录轨迹/));
  assert.equal(screen.queryByText(/^回放 /), null);
  assert.deepEqual(requests.slice(2), [
    sessions + "/B/trajectory",
    sessions + "/B",
    sessions + "/B/trajectory?before=a%2Fb",
  ]);
});

test("更换聊天时丢弃旧请求，轨迹失败可重试，正式答复失败仍可回放", async () => {
  const first = Promise.withResolvers();
  let attempts = 0;
  const unauthorized = vi.fn();
  picker(async (url) => {
    if (url === recent)
      return Response.json({
        sessions: [chat("A"), chat("B")],
        nextCursor: null,
      });
    if (url === sessions + "/A/trajectory") return first.promise;
    if (url === sessions + "/B/trajectory") {
      if (++attempts === 1)
        return Response.json({ error: "轨迹读取失败" }, { status: 503 });
      if (attempts === 2) return page([latest]);
      return Response.json({ error: "请登录" }, { status: 401 });
    }
    return Response.json({ error: "无法获取消息" }, { status: 503 });
  }, unauthorized);
  await screen.findByText("对话A");
  click(/对话A/);
  click(/更换聊天/);
  click(/对话B/);
  await screen.findByText("轨迹读取失败");
  click("重试");
  await screen.findByText("回放 reply · 仅轨迹");
  await act(async () => first.resolve(page([{ ...latest, id: "late" }])));
  assert.ok(screen.getByText("回放 reply · 仅轨迹"));
  click("刷新轨迹");
  await waitFor(() => assert.equal(unauthorized.mock.calls.length, 1));
});
