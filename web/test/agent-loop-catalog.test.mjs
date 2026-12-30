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
      editingScope: null,
      onEditingScopeChange: () => {},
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
        {
          name: "read_plans",
          label: "查看近期计划",
          description: "按看板顺序查看近期计划",
          mode: "on_demand",
          parameters: {
            type: "object",
            properties: {
              marker: { type: "string", description: "来自服务端的参数定义" },
            },
            required: ["marker"],
            additionalProperties: false,
          },
        },
        {
          name: "create_plan",
          label: "新增计划",
          description: "新增一项计划",
          mode: "off",
        },
        ...extensions,
      ],
    },
  });
  click("下一步");
  click("播放");
  click(/^内置工具 ·/);
  const tools = within(dialog());
  fireEvent.click(await tools.findByText("查看近期计划"));
  assert.match(dialog().textContent, /标准工具定义（JSON Schema）/);
  assert.match(dialog().textContent, /"name": "read_plans"/);
  assert.match(dialog().textContent, /"marker"/);
  assert.match(dialog().textContent, /全部参数必填/);
  assert.match(dialog().textContent, /返回值.*文本/s);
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
  assert.match(dialog().textContent, /skill.*SKILL.md.*run_skill/s);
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

test("循环外按搭话条件读取日记，分开演示写便签，切换线路或关闭后停止播放", () => {
  const requests = openLoop({});
  click("下一步");
  const mainStep = screen.getByRole("button", { current: "step" }).textContent;
  click(/^循环外扩展 ·/);
  const view = within(dialog());
  const go = (name) => click(name, view);
  const current = () =>
    view.getByRole("button", { current: "step" }).textContent;
  const order = () =>
    view.getByRole("list", { name: "执行顺序与分支" }).textContent;
  assert.match(
    order(),
    /问候或定时搭话.*检查关心频率.*准备记忆和个人日记.*读取多云日记.*模型选择回应.*核对话题并返回/,
  );
  go("播放");
  go(/准备记忆和个人日记/);
  assert.ok(view.getByRole("button", { name: "播放" }));
  go("查看个人日记摘录线路");
  assert.match(current(), /进入主动关心/);
  go("下一步");
  assert.match(view.getByRole("region").textContent, /助手配置.*系统扩展/);
  go("上一步");
  assert.ok(view.getByRole("button", { name: "上一步" }).disabled);
  go(/加入近期记录/);
  go("查看多云日记摘录线路");
  assert.match(
    order(),
    /判断搭话场景.*检查来源开关.*筛选可见记录.*截取近期片段.*合入搭话请求/,
  );
  go(/截取近期片段/);
  assert.match(dialog().textContent, /近 7 天.*3 篇.*240 字/);
  go("播放");
  go("写入便签");
  assert.match(current(), /检查当天任务/);
  assert.ok(view.getByRole("button", { name: "播放" }));
  assert.match(
    order(),
    /领取写入任务.*准备多云对话.*生成并检查便签.*保存并按需通知/,
  );
  go("查看源码 · 线路依据");
  assert.match(
    dialog().textContent,
    /Promise\.all.*sendScheduledReminders.*runDiaryTask.*runDueChats.*writeMascotDiary/s,
  );
  go("关闭弹窗");
  assert.equal(
    screen.getByRole("button", { current: "step" }).textContent,
    mainStep,
  );
  assert.deepEqual(requests, []);
});

test("飞书两路并行且重试策略不同，救急与清醒提醒独立，所有跳转只读", () => {
  const requests = openLoop({});
  click(/^循环外扩展 ·/);
  const view = within(dialog());
  const go = (name) => click(name, view);
  const graph = () => view.getByRole("region").textContent;
  go("飞书机器人提醒");
  assert.match(
    graph(),
    /并行.*检查戒烟回访.*计算时间并领取.*推送并校验回执.*释放后可重试.*核对并标记已发送/,
  );
  go("查看戒烟回访线路");
  assert.match(
    graph(),
    /检查计划提醒.*领取到期记录.*并行发送通用提示.*不再领取.*记录发送时间/,
  );
  go(/领取到期记录/);
  assert.match(graph(), /15 分钟.*10 条/);
  go("查看救急建议线路");
  assert.match(graph(), /直接返回.*复用动作.*最多再试一次.*保持原到期时间/);
  go(/保存动作与回访时间/);
  assert.ok(view.getByRole("button", { name: "下一步" }).disabled);
  go("重播");
  assert.ok(view.getByRole("button", { name: "暂停" }));
  go("清醒提醒");
  assert.match(
    graph(),
    /进入戒烟追踪.*读统计.*请求文本模型.*清理并显示文本.*安排下一次刷新/,
  );
  go(/安排下一次刷新/);
  assert.match(graph(), /5 分钟.*隐藏.*暂停/);
  assert.deepEqual(requests, []);
});

test("真实回放单列循环外示意，不把示意作为本轮调用记录", async () => {
  const requests = openLoop({
    "/api/chat/sessions?space=chat": {
      sessions: [
        { id: "s", title: "历史对话", updatedAt: "2026-12-30T01:00:00Z" },
      ],
      nextCursor: null,
    },
    "/api/chat/sessions/s/trajectory": {
      runs: [
        {
          id: "attempt",
          state: "interrupted",
          records: [
            {
              id: "u",
              kind: "user",
              text: "示例问题",
              step: 1,
              state: "complete",
            },
          ],
        },
      ],
      nextCursor: null,
    },
  });
  click("真实回放");
  await screen.findByText("历史对话");
  click(/历史对话/);
  await screen.findByText(/循环外线路仅作示意/);
  click("播放");
  click(/^循环外扩展 ·/);
  assert.ok(within(dialog()).getByText("主动关心"));
  click("关闭弹窗", within(dialog()));
  assert.ok(screen.getByRole("button", { name: "播放" }));
  assert.ok(!screen.queryByText("主动关心"));
  assert.deepEqual(requests, [
    ["/api/chat/sessions?space=chat", "GET"],
    ["/api/chat/sessions/s/trajectory", "GET"],
  ]);
});
