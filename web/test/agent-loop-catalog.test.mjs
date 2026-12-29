import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { test, vi } from "vitest";
import ChatMorePanel from "../src/ChatMorePanel.tsx";

function openLoop(responses) {
  const requests = [];
  vi.stubGlobal("fetch", async (url, init) => {
    requests.push([url, init?.method ?? "GET"]);
    return responses[url]
      ? Response.json(responses[url])
      : Response.json({ error: "目录不可用" }, { status: 503 });
  });
  render(
    createElement(ChatMorePanel, {
      visible: true,
      tab: "agent-loop",
      config: { roles: [], settings: null },
      schedule: { revision: 0 },
      onUnauthorized: vi.fn(),
    }),
  );
  assert.deepEqual(requests, []);
  return requests;
}

const click = (name, scope = screen) =>
  fireEvent.click(scope.getByRole("button", { name }));
const dialog = () => screen.getByRole("dialog");

test("按图中接入点查看工具定义和扩展，关闭后仍在原步骤并暂停播放", async () => {
  const extensions = [
    ["compact_context", "上下文自动压缩"],
    ["watchdog", "重复调用保护"],
    ["tool_summary", "工具调用摘要"],
    ["generate_title", "自动生成标题"],
  ].map(([name, label]) => ({
    name,
    label,
    mode: name === "generate_title" ? "off" : "auto",
    description: label,
    extension: { name, prompt: "PRIVATE" },
  }));
  const requests = openLoop({
    "/api/chat/tools": {
      tools: [
        { name: "read_plans", label: "查看近期计划", mode: "on_demand" },
        { name: "create_plan", label: "新增计划", mode: "off" },
        ...extensions,
      ],
    },
  });
  click("下一步");
  click("播放");
  click(/^内置工具 ·/);
  const tools = within(dialog());
  fireEvent.click(await tools.findByText("查看近期计划"));
  assert.match(dialog().textContent, /read_plans.*无需传参.*返回值/s);
  assert.match(dialog().textContent, /create_plan.*已关闭/s);
  assert.doesNotMatch(
    dialog().textContent,
    /watchdog|compact_context|tool_summary|generate_title/,
  );
  click("关闭弹窗", tools);
  assert.ok(screen.getByRole("button", { name: "播放" }));
  assert.match(
    screen.getByRole("button", { current: "step" }).textContent,
    /模型判断/,
  );

  click(/^重复检查 ·/);
  const ext = within(dialog());
  assert.match(dialog().textContent, /重复调用保护.*watchdog/s);
  assert.doesNotMatch(dialog().textContent, /read_plans|自动生成标题/);
  click("组装上下文", ext);
  assert.match(dialog().textContent, /上下文自动压缩.*长期记忆/s);
  click("接收结果", ext);
  assert.match(dialog().textContent, /工具调用摘要.*tool_summary/s);
  click("回复后", ext);
  assert.match(dialog().textContent, /自动生成标题.*已关闭/s);
  assert.doesNotMatch(dialog().textContent, /PRIVATE/);
  click("循环外", ext);
  for (const title of [
    "主动关心",
    "多云日记",
    "我的日记",
    "飞书机器人提醒",
    "AI 戒烟劝告",
  ])
    assert.ok(ext.getByText(title));
  assert.deepEqual(requests, [["/api/chat/tools", "GET"]]);
});

test("Skill 目录展示内置和用户技能，切换到调用和返回阶段不会读取正文或执行", async () => {
  const requests = openLoop({
    "/api/chat/skills": {
      skills: [
        { name: "office-docx", description: "我的文档技能", enabled: true },
        { name: "weekly-review", description: "每周复盘", enabled: false },
      ],
    },
  });
  click(/^Skill 目录 ·/);
  const skill = within(dialog());
  await skill.findByText("我的文档技能");
  assert.match(
    dialog().textContent,
    /four-plans.*同名用户技能优先.*weekly-review.*已停用/s,
  );
  click("执行工具", skill);
  assert.match(dialog().textContent, /load_skill.*SKILL.md.*run_skill/s);
  click("接收结果", skill);
  assert.match(dialog().textContent, /读取技能不会增加工具权限/);
  assert.deepEqual(requests, [["/api/chat/skills", "GET"]]);
});

test("MCP 只读授权，区分已停用和仅保存的服务，不发起发现或泄露连接信息", async () => {
  const requests = openLoop({
    "/api/settings/mcp": {
      mcpServers: {
        weather: { url: "https://pianam.cn/weather-mcp/mcp" },
        project: {
          url: "https://private.test",
          headers: { Authorization: "PRIVATE" },
          displayName: "项目",
          enabled: false,
          allowedTools: ["list_projects"],
        },
        archive: {
          type: "stdio",
          command: "PRIVATE",
          env: { token: "PRIVATE" },
        },
        empty: { url: "https://other.test", allowedTools: [] },
      },
    },
  });
  click("直接回答");
  click(/^MCP 调用 ·/);
  const mcp = within(dialog());
  await mcp.findByText("项目");
  assert.match(
    dialog().textContent,
    /tools\/call.*weather.query_weather.*已停用.*list_projects.*仅保存配置.*未授权工具/s,
  );
  assert.doesNotMatch(dialog().textContent, /PRIVATE|private.test|https:/);
  click("组装上下文", mcp);
  assert.match(dialog().textContent, /tools\/list.*未明确标为可写/s);
  click("接收结果", mcp);
  assert.match(dialog().textContent, /结果或错误作为工具消息/);
  assert.deepEqual(requests, [["/api/settings/mcp", "GET"]]);
});

test("循环外说明无需请求，MCP 读取失败可重试，空配置不展示假数据", async () => {
  const responses = {};
  const requests = openLoop(responses);
  click(/^循环外扩展 ·/);
  assert.ok(within(dialog()).getByText("主动关心"));
  assert.deepEqual(requests, []);
  click("关闭弹窗", within(dialog()));
  click(/^MCP 发现 ·/);
  const mcp = within(dialog());
  await mcp.findByRole("alert");
  responses["/api/settings/mcp"] = { mcpServers: {} };
  click("重试", mcp);
  await mcp.findByText(/尚未配置服务/);
  assert.equal(requests.length, 2);
});
