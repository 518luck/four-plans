import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { test, vi } from "vitest";
import AgentLoopPanel from "../src/AgentLoopPanel.tsx";
import { buildReplay, contextMetrics } from "../src/agentReplay.ts";

const row = (kind, step, data = {}) => ({
  kind,
  step,
  state: "complete",
  text: "",
  ...data,
});
const run = (records, state = "complete") => ({
  id: "reply",
  turn: 1,
  state,
  records: records.map((r, i) => ({ ...r, id: "r" + i })),
});
const user = row("user", 1, { text: "我的问题", source: "用户" });
const system = row("system", 1, {
  prompt: "本轮角色",
  tools: ["load_skill", "mcp__demo__lookup", "read_plans"],
});
const first = row("message", 1, {
  model: "测试模型",
  usage: {
    input: 180,
    cacheWrite: 10,
    cacheRead: 20,
    output: 17,
    totalTokens: 227,
  },
  inputContext: {
    history: 8,
    systemChars: 123,
    toolResults: 0,
    foldedSkills: 0,
  },
});
const second = row("message", 2, {
  text: "本步输出",
  usage: {
    input: 260,
    cacheRead: 0,
    cacheWrite: 0,
    output: 20,
    totalTokens: 280,
  },
  inputContext: {
    history: 6,
    systemChars: 119,
    toolResults: 2,
    foldedSkills: 1,
  },
});
const skill = row("tool", 1, {
  toolName: "load_skill",
  skillName: "daily",
  args: '{"name":"daily","path":"docs/foo.md"}',
  callId: "one",
  text: "技能返回",
  watchdog: "passed",
});
const mcp = row("tool", 1, {
  toolName: "mcp__demo__lookup",
  args: '{"id":12}',
  text: "查找失败",
  callId: "two",
  state: "failed",
  watchdog: "blocked",
});

test("按本轮保存顺序回放，初始压缩、并行调用、标题失败分别展示，快照有增有减", () => {
  const replay = buildReplay(
    run([
      user,
      row("compacted", 0, { text: "压缩输出" }),
      system,
      first,
      skill,
      mcp,
      second,
      row("generate_title", 3, { state: "failed", error: "标题失败" }),
    ]),
    "正式回复和交付链接",
  );
  assert.deepEqual(
    replay.frames.map((x) => x.node),
    [
      "context",
      "context",
      "context",
      "model",
      "tools",
      "result",
      "context",
      "model",
      "answer",
      "answer",
    ],
  );
  const [input, summary, initial, , request, result, next, , title, final] =
    replay.frames;
  assert.equal(input.system, undefined);
  assert.equal(summary.sample, "压缩输出");
  assert.match(initial.sample, /输入 Token +210/);
  assert.match(request.sample, /docs\/foo.md.*mcp__demo__lookup/s);
  assert.doesNotMatch(request.sample, /技能返回|查找失败/);
  assert.equal(result.records.length, 2);
  assert.match(result.sample, /技能返回.*查找失败/s);
  assert.match(
    result.detail,
    /daily.*docs\/foo.md.*已完成.*mcp__demo__lookup.*失败/s,
  );
  assert.deepEqual(contextMetrics(next.input, next.previous), {
    "输入 Token": "260 (+50)",
    历史消息: "6 (-2)",
    工具结果: "2 (+2)",
    收起技能页: "1 (+1)",
    系统文本长度: "119 (-4)",
  });
  assert.equal(title.sample, "标题失败");
  assert.equal(final.sample, "正式回复和交付链接");
});

test("旧轮次、工具拒绝后重试、失败和中断均不推算输入、执行、技能加载或最终回复", () => {
  const replay = buildReplay(
    run(
      [
        system,
        user,
        row("message", 1, { state: "failed", error: "拒绝工具" }),
        row("system", 2, { tools: [] }),
        row("message", 2, { text: "残留文字", state: "interrupted" }),
      ],
      "interrupted",
    ),
    "不应出现",
  );
  assert.equal(replay.direct, true);
  assert.ok(!replay.jumps.some((j) => j.node === "tools"));
  assert.match(replay.frames[0].sample, /输入 Token +未记录/);
  assert.deepEqual(replay.frames[2].priorSystem.tools, system.tools);
  assert.deepEqual(replay.frames[2].system.tools, []);
  assert.match(replay.frames.at(-1).title, /中断/);
  assert.doesNotMatch(
    replay.frames.at(-1).sample,
    /不应出现|残留文字|拒绝工具/,
  );
  const partial = buildReplay(
    run(
      [
        row("tool", 1, {
          toolName: "load_skill",
          args: '{"name":"截断',
          state: "failed",
        }),
      ],
      "failed",
    ),
  );
  assert.match(partial.frames[1].detail, /技能名未记录.*失败/);
  assert.equal(partial.question, "提问未记录");
  assert.ok(!partial.jumps.some((j) => j.category === "extension"));
});

test("真实回放按实际工具数计数，按阶段查看原始记录，不查询当前目录也不再次执行", async () => {
  const requests = [];
  const trace = run([system, user, first, skill, mcp, second]);
  vi.stubGlobal("fetch", async (url, options) => {
    requests.push([url, options?.method ?? "GET"]);
    if (url.endsWith("?space=chat"))
      return Response.json({
        sessions: [
          {
            id: "session",
            title: "测试会话",
            updatedAt: "2026-12-29T08:00:00.000Z",
          },
        ],
        nextCursor: null,
      });
    if (url.endsWith("/trajectory"))
      return Response.json({ runs: [trace], nextCursor: null });
    return Response.json({
      messages: [{ id: "reply", role: "assistant", content: "正式回答" }],
    });
  });
  const onInspect = vi.fn();
  render(createElement(AgentLoopPanel, { onInspect, onUnauthorized: vi.fn() }));
  const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
  click("真实回放");
  await screen.findByText("测试会话");
  click(/测试会话/);
  await screen.findByText("第 1 次请求的上下文");
  click("播放");
  click(/跳到.*MCP 调用/);
  assert.ok(screen.getByRole("button", { name: "播放" }));
  assert.ok(screen.getByText("工具请求 · 2 项"));
  assert.match(
    screen.getByText("工具请求", {
      selector: ".loop-totals span",
      exact: false,
    }).textContent,
    /2/,
  );
  click("查看本步记录");
  const dialog = () => screen.getByRole("dialog");
  assert.match(
    dialog().textContent,
    /调用 ID · one.*foo.md.*调用 ID · two.*拦截重复请求/s,
  );
  assert.doesNotMatch(dialog().textContent, /技能返回|查找失败/);
  click("关闭弹窗");
  click("下一步");
  click("下一步");
  click("查看本步记录");
  assert.ok(within(dialog()).getByText("本轮角色"));
  assert.match(dialog().textContent, /技能返回.*查找失败/s);
  click("关闭弹窗");
  click("正式回复");
  await screen.findByText("正式回答");
  assert.equal(onInspect.mock.calls.length, 0);
  assert.deepEqual(requests, [
    ["/api/chat/sessions?space=chat", "GET"],
    ["/api/chat/sessions/session/trajectory", "GET"],
    ["/api/chat/sessions/session", "GET"],
  ]);
});
