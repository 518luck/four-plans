import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ChatMorePanel from "../src/ChatMorePanel.tsx";
import PerceptionScopeItems from "../src/PerceptionScopeItems.tsx";
import { perceptionCatalog } from "../src/perceptionCatalog.ts";
import { setAiChatSkillEnabled } from "../src/api.ts";

vi.mock("../src/api.ts", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, setAiChatSkillEnabled: vi.fn() };
});

const skills = [
  { name: "weekly-review", description: "每周复盘", enabled: true },
];
const tools = [
  {
    name: "read_plans",
    label: "查看近期计划",
    description: "读取今天和三天计划的任务标题及完成状态。",
    mode: "on_demand",
  },
  {
    name: "generate_title",
    label: "自动生成标题",
    description: "新聊天首轮回答后生成标题。",
    mode: "auto",
    extension: {
      name: "generate_title",
      prompt: "生成标题",
      defaultPrompt: "生成标题",
    },
  },
];
const mcp = {
  mcpServers: {
    weather: {
      url: "https://private.test/mcp",
      displayName: "天气服务",
      enabled: true,
    },
  },
};
const settings = {
  personality: "easygoing",
  mascotMemory: "想去海边",
  careTopics: ["旅行"],
  careDiary: true,
  carePersonalDiary: false,
  personalDiaryAccess: false,
  providerId: "",
  featureModels: {},
};

function makeContext() {
  return {
    skillCatalog: {
      items: skills,
      setItems() {},
      loadError: "",
      retry() {},
    },
    catalog: {
      items: tools,
      saving: false,
      error: "",
      setError() {},
      save: vi.fn(async () => {}),
      loadError: "",
      retry() {},
      setItems() {},
    },
    mcpCatalog: {
      items: mcp,
      setItems() {},
      loadError: "",
      retry() {},
    },
    config: {
      settings,
      available: [],
      providers: [],
      saving: false,
      saveError: null,
      clearSaveError() {},
      reload() {},
      save: vi.fn(async () => true),
      smallTalkReady: false,
      providerLoadError: "",
      settingsLoadError: "",
    },
    reminders: {
      settings: {
        enabled: true,
        quitFollowupEnabled: false,
        webhookUrl: "https://example.org/hook",
        webhookSecret: "private-secret",
        defaultAdvance: 5,
      },
      loading: false,
      onRetry() {},
      onSaved() {},
    },
    activeModel: {},
    onOpenDefaults() {},
    onOpenDiary() {},
    onUnauthorized() {},
  };
}

function renderCards(ids, capabilities = makeContext()) {
  const options = perceptionCatalog(skills, tools, mcp);
  return {
    capabilities,
    html: renderToStaticMarkup(
      createElement(PerceptionScopeItems, {
        ids,
        options,
        label: "本页添加",
        capabilities,
      }),
    ),
  };
}

function card(document, title) {
  return Array.from(document.querySelectorAll(".ai-chat-catalog-card")).find(
    (entry) => entry.querySelector("h2, h3")?.textContent.includes(title),
  );
}

test("感知范围的展开区用来源页卡片展示能力，并保留开关和详情", () => {
  const ids = [
    "builtin:four-plans-doc",
    "builtin:office-docx",
    "skill:weekly-review",
    "tool:read_plans",
    "extension:generate_title",
    "extension:memory",
    "extension:careDiary",
    "extension:feishu_reminder",
    "extension:quit_advice",
    "mcp:weather",
    "context:runtime",
    "skill:ghost",
  ];
  const { html } = renderCards(ids);
  const page = new DOMParser().parseFromString(html, "text/html");
  assert.deepEqual(
    Array.from(
      page.querySelectorAll(".ai-chat-catalog-card"),
      (entry) => entry.querySelector("h2, h3")?.textContent ?? "",
    ),
    [
      "四格计划产品知识库",
      "Word 文档",
      "weekly-review",
      "查看近期计划",
      "自动生成标题",
      "长期记忆",
      "多云日记",
      "飞书机器人提醒",
      "AI 戒烟劝告",
      "天气服务HTTP",
      "运行时上下文",
    ],
  );
  assert.match(page.body.textContent, /已移除 · ghost/);
  assert.doesNotMatch(page.body.textContent, /private-secret|private\.test/);

  const builtin = card(page, "四格计划产品知识库");
  assert.match(builtin.textContent, /four-plans-doc/);
  assert.ok(
    builtin.querySelector('button[aria-label="查看四格计划产品知识库"]'),
  );
  assert.equal(builtin.querySelector('[data-slot="switch"]'), null);

  const office = card(page, "Word 文档");
  assert.match(office.textContent, /office-docx/);
  assert.equal(office.querySelector("button[aria-label]"), null);

  const skill = card(page, "weekly-review");
  assert.match(skill.textContent, /Skill/);
  assert.ok(
    skill.querySelector(
      '[data-slot="switch"][aria-label="启用技能：weekly-review"]',
    ),
  );
  assert.ok(skill.querySelector('button[aria-label="编辑技能 weekly-review"]'));

  const tool = card(page, "查看近期计划");
  assert.match(tool.textContent, /Tool/);
  assert.match(tool.textContent, /查看今天和三天计划的任务进度/);
  assert.ok(
    tool.querySelector('[data-slot="switch"][aria-label="查看近期计划"]'),
  );
  assert.ok(tool.querySelector('button[aria-label="工具详情：查看近期计划"]'));

  const extension = card(page, "自动生成标题");
  assert.match(extension.textContent, /Prompt/);
  assert.match(extension.textContent, /跟随聊天模型 · 默认提示词/);
  assert.ok(
    extension.querySelector('[data-slot="switch"][aria-label="自动生成标题"]'),
  );
  assert.ok(
    extension.querySelector('button[aria-label="扩展详情：自动生成标题"]'),
  );

  const memory = card(page, "长期记忆");
  assert.match(memory.textContent, /Memory/);
  assert.match(memory.textContent, /已填写/);
  assert.ok(memory.querySelector('button[aria-label="扩展详情：长期记忆"]'));
  assert.equal(memory.querySelector('[data-slot="switch"]'), null);

  const diary = card(page, "多云日记");
  assert.match(diary.textContent, /Context/);
  assert.ok(diary.querySelector('[data-slot="switch"][aria-label="多云日记"]'));

  const reminder = card(page, "飞书机器人提醒");
  assert.match(reminder.textContent, /Webhook/);
  assert.ok(
    reminder.querySelector('button[aria-label="扩展详情：飞书机器人提醒"]'),
  );

  const advice = card(page, "AI 戒烟劝告");
  assert.match(advice.textContent, /AI/);
  assert.ok(
    advice.querySelector('[data-slot="switch"][aria-label="启用 AI 戒烟劝告"]'),
  );

  const weather = card(page, "天气服务");
  assert.match(weather.textContent, /MCP/);
  assert.ok(
    weather.querySelector('[data-slot="switch"][aria-label="启用天气服务"]'),
  );
  assert.ok(
    weather.querySelector('button[aria-label="查看 天气服务 的工具详情"]'),
  );

  const context = card(page, "运行时上下文");
  assert.match(context.textContent, /Context/);
  assert.equal(context.querySelector('[data-slot="switch"], button'), null);
});

test("感知范围卡片上的开关直接启停对应能力", async () => {
  setAiChatSkillEnabled.mockResolvedValue({
    name: "weekly-review",
    description: "每周复盘",
    enabled: false,
  });
  const capabilities = makeContext();
  render(
    createElement(PerceptionScopeItems, {
      ids: ["skill:weekly-review", "tool:read_plans"],
      options: perceptionCatalog(skills, tools, mcp),
      label: "本页添加",
      capabilities,
    }),
  );
  fireEvent.click(screen.getByRole("switch", { name: "查看近期计划" }));
  assert.deepEqual(capabilities.catalog.save.mock.calls[0], [
    { name: "read_plans", mode: "off" },
  ]);
  fireEvent.click(
    screen.getByRole("switch", { name: "启用技能：weekly-review" }),
  );
  await waitFor(() => {
    assert.deepEqual(setAiChatSkillEnabled.mock.calls[0], [
      "weekly-review",
      false,
    ]);
  });
});

test("技能保存期间，其他技能不能显示可操作却忽略点击", async () => {
  const pending = Promise.withResolvers();
  setAiChatSkillEnabled.mockReturnValueOnce(pending.promise);
  const capabilities = makeContext();
  const other = { ...skills[0], name: "notes" };
  capabilities.skillCatalog.items = [...skills, other];
  render(
    createElement(PerceptionScopeItems, {
      ids: ["skill:weekly-review", "skill:notes"],
      options: perceptionCatalog(capabilities.skillCatalog.items, tools, mcp),
      label: "本页添加",
      capabilities,
    }),
  );
  fireEvent.click(
    screen.getByRole("switch", { name: "启用技能：weekly-review" }),
  );
  const toggle = screen.getByRole("switch", { name: "启用技能：notes" });
  assert.equal(toggle.getAttribute("aria-disabled"), "true");
  pending.resolve({ ...skills[0], enabled: false });
  await waitFor(() =>
    assert.notEqual(toggle.getAttribute("aria-disabled"), "true"),
  );
});

test("全局、本页和 MCP 页共用保存状态，下一次写入保留前次停用和其他授权", async () => {
  const notes = {
    url: "https://notes.test/mcp",
    displayName: "笔记",
    allowedTools: ["read"],
  };
  const config = { mcpServers: { ...mcp.mcpServers, notes } };
  const scopes = { global: ["mcp:weather"], board: ["mcp:notes"] };
  const first = Promise.withResolvers();
  const writes = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path, init) => {
    if (path === "/api/assistant/perception") return Response.json({ scopes });
    if (path === "/api/chat/skills") return Response.json({ skills: [] });
    if (path === "/api/chat/tools") return Response.json({ tools: [] });
    if (path === "/api/settings/mcp/discover") {
      const { mcpServers } = JSON.parse(init.body);
      return Response.json(
        Object.fromEntries(
          Object.keys(mcpServers).map((k) => [k, { tools: [] }]),
        ),
      );
    }
    assert.equal(path, "/api/settings/mcp");
    if (init.method !== "PUT") return Response.json(config);
    const next = JSON.parse(init.body);
    writes.push(next.mcpServers);
    if (writes.length === 1) await first.promise;
    if (writes.length === 2)
      return Response.json({ error: "保存失败，请重试" }, { status: 503 });
    return Response.json(next);
  });
  const panel = (tab) =>
    createElement(ChatMorePanel, {
      visible: true,
      tab,
      config: { roles: [], settings: null },
      schedule: { revision: 0 },
      onUnauthorized() {},
    });
  const { rerender } = render(panel("context"));
  fireEvent.click(await screen.findByRole("button", { name: "计划总览" }));
  const weatherSwitch = () =>
    screen.getByRole("switch", { name: "启用天气服务" });
  const notesSwitch = () => screen.getByRole("switch", { name: "启用笔记" });
  fireEvent.click(weatherSwitch());
  fireEvent.click(notesSwitch());
  assert.equal(writes.length, 1);
  assert.equal(writes[0].weather.enabled, false);
  rerender(panel("mcp"));
  assert.ok(screen.getByRole("button", { name: "批量编辑" }).disabled);
  fireEvent.click(notesSwitch());
  assert.equal(writes.length, 1);
  first.resolve();
  await waitFor(() =>
    assert.equal(weatherSwitch().getAttribute("aria-checked"), "false"),
  );
  fireEvent.click(notesSwitch());
  assert.match((await screen.findByRole("alert")).textContent, /保存失败/);
  assert.equal(notesSwitch().getAttribute("aria-checked"), "true");
  fireEvent.click(notesSwitch());
  await waitFor(() =>
    assert.equal(notesSwitch().getAttribute("aria-checked"), "false"),
  );
  assert.equal(screen.queryByRole("alert"), null);
  assert.deepEqual(writes[2], {
    weather: writes[0].weather,
    notes: { ...notes, enabled: false },
  });
});
