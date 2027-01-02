import assert from "node:assert/strict";
import { expect, test, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import PerceptionOverview from "../src/PerceptionOverview.tsx";
import PerceptionScopeItems from "../src/PerceptionScopeItems.tsx";
import PerceptionEditor from "../src/PerceptionEditor.tsx";
import { perceptionCatalog } from "../src/perceptionCatalog.ts";
import { setAiChatSkillEnabled } from "../src/api.ts";
import { toast } from "../src/components/ui/toast.tsx";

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

test("全局共用卡片只在顶部展开，页面仅展示本页添加的能力", async () => {
  const onEdit = vi.fn();
  render(
    createElement(PerceptionOverview, {
      search: "",
      scopes: {
        global: ["builtin:four-plans", "context:runtime"],
        board: ["context:runtime", "tool:read_plans"],
        statistics: ["context:runtime"],
      },
      options: perceptionCatalog(skills, tools, mcp),
      capabilities: makeContext(),
      onEdit,
    }),
  );
  const button = (name) => screen.getByRole("button", { name });
  fireEvent.click(button("计划总览"));
  assert.ok(await screen.findByText("查看近期计划"));
  assert.equal(
    screen.queryAllByText(/^(全局共用|运行时上下文|四格计划)$/).length,
    0,
  );
  fireEvent.click(button("全局"));
  assert.ok(await screen.findByText("运行时上下文"));
  assert.ok(screen.getByText("四格计划"));
  assert.equal(button("计划总览").getAttribute("aria-expanded"), "false");
  assert.equal(screen.queryByRole("button", { name: "计划统计" }), null);
  fireEvent.click(button("计划统计配置"));
  assert.equal(onEdit.mock.calls[0][0], "statistics");
});

test("感知范围的展开区用来源页卡片展示能力，并保留开关和详情", () => {
  const ids = [
    "builtin:four-plans",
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
      "四格计划",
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

  const builtin = card(page, "四格计划");
  const office = card(page, "Word 文档");
  const skill = card(page, "weekly-review");
  for (const entry of [builtin, office, skill])
    assert.equal(
      entry.querySelector('[data-slot="badge"]').textContent,
      "Skill",
    );

  assert.ok(
    builtin.querySelector('button[aria-label="查看内置技能 四格计划"]'),
  );
  assert.equal(builtin.querySelector('[data-slot="switch"]'), null);

  assert.ok(
    office.querySelector('button[aria-label="查看内置技能 Word 文档"]'),
  );
  assert.equal(office.querySelector('[data-slot="switch"]'), null);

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

test("感知范围内可查看四格计划的技能文件和同一包的使用手册", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      markdown: "---\nname: four-plans\ndescription: 四格计划\n---\n按需查阅",
      files: [
        {
          path: "references/index.md",
          base64:
            Buffer.from("# 四格计划使用指南\n包内手册示例").toString("base64"),
        },
      ],
    }),
  );
  render(
    createElement(PerceptionScopeItems, {
      ids: ["builtin:four-plans"],
      options: perceptionCatalog(skills, tools, mcp),
      label: "全局共用",
      capabilities: makeContext(),
    }),
  );
  assert.equal(fetch.mock.calls.length, 0);
  const button = (name) => screen.getByRole("button", { name });
  fireEvent.click(button("查看内置技能 四格计划"));
  const dialog = await screen.findByRole("dialog", { name: "四格计划" });
  await screen.findByRole("button", { name: "references/index.md" });
  assert.match(dialog.textContent, /内置技能 · four-plans · 只读/);
  assert.equal(button("SKILL.md").getAttribute("aria-current"), "true");
  fireEvent.click(button("使用手册"));
  const manual = await screen.findByRole("article", {
    name: "四格计划使用指南",
  });
  assert.match(manual.textContent, /包内手册示例/);
  fireEvent.click(button("技能文件"));
  assert.ok(button("references/index.md"));
  assert.deepEqual(
    fetch.mock.calls.map(([url]) => url),
    ["/api/chat/skills/builtin?name=four-plans"],
  );
});

test("感知配置保存失败时使用浮动提示", async () => {
  const notify = vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  const save = vi.fn(async () => {
    throw new Error("保存失败");
  });
  render(
    createElement(PerceptionEditor, {
      scope: "global",
      scopes: { global: ["skill:weekly-review"] },
      options: perceptionCatalog(skills, tools, mcp),
      query: "",
      onSave: save,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  await waitFor(() =>
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "error", title: "保存失败" }),
    ),
  );
  expect(screen.queryByRole("alert")).toBeNull();
});
