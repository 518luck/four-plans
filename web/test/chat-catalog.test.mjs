import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  fireEvent,
  render as renderDom,
  screen,
  within,
} from "@testing-library/react";
import { chatExtensionSource } from "../scripts/chatExtensionSource.ts";
import { matchesCatalog, searchMcpServers } from "../src/chatCatalog.ts";
import ChatExtensionPrinciple from "../src/ChatExtensionPrinciple.tsx";
import ChatMorePanel from "../src/ChatMorePanel.tsx";
import ChatToolPrinciple, { toolGuides } from "../src/ChatToolPrinciple.tsx";
import AiChatToolsPanel from "../src/AiChatToolsPanel.tsx";
import RuntimePluginsPanel from "../src/RuntimePluginsPanel.tsx";
import PlanProposalCard from "../src/PlanProposalCard.tsx";
import PerceptionOverview from "../src/PerceptionOverview.tsx";
import { perceptionCatalog } from "../src/perceptionCatalog.ts";
import PerceptionEditor from "../src/PerceptionEditor.tsx";
import AiChatRolesPanel from "../src/AiChatRolesPanel.tsx";
import McpConfigPanel from "../src/McpConfigPanel.tsx";
import McpPrinciple from "../src/McpPrinciple.tsx";
import McpServerCard from "../src/McpServerCard.tsx";
import {
  applyMcpConnections,
  mcpConnections,
  parseMcpServerDraft,
  pendingMcpConnections,
} from "../src/mcpConnections.ts";
import { parseMcpConfig } from "../../shared/mcpConfig.mts";
import { boardTools } from "../../shared/boardTools.ts";
import { beijingDate } from "../../shared/planDates.mts";
import { productPages } from "../../shared/productContext.ts";

function parseHtml(html) {
  return new DOMParser().parseFromString(html, "text/html");
}

function markup(document) {
  return document.documentElement.outerHTML;
}

test("内置工具、系统扩展和 MCP 的原理都能定位到相应的项目或 DSH 源码", async () => {
  const {
    titleTrigger,
    titleRequest,
    titleResult,
    compactTrigger,
    compactRetention,
    compactSummary,
    watchdogLoop,
    watchdogKey,
    watchdogResult,
    toolSummaryEvents,
    toolSummaryRecords,
    toolSummaryGroups,
    toolSummaryHistory,
    mcpDiscovery,
    mcpPermissions,
    mcpDeclaration,
    mcpCall,
  } = chatExtensionSource;
  const code = (parts) => parts.map((part) => part.code).join("\n");
  assert.match(
    code(chatExtensionSource.toolDispatch),
    /inputBudget[\s\S]*tools.register[\s\S]*validator\.validate[\s\S]*tool\.execute[\s\S]*messages\.push\(\{[\s\S]*createToolResultMessage/,
  );
  assert.match(code(titleTrigger), /newChat[\s\S]*await generateChatTitle\(/);
  assert.match(code(titleRequest), /JSON\.stringify\(\{ question, answer \}\)/);
  assert.match(
    code(titleRequest),
    /requestChatText[\s\S]*system: instruction[\s\S]*installLlm[\s\S]*ctx\.llm\.stream[\s\S]*system: options\.system/,
  );
  assert.match(
    code(titleResult),
    /slice\(0, 24\)[\s\S]*generated\?\.title.*firstSentence/,
  );
  assert.match(
    code(compactTrigger),
    /DEFAULT_COMPACTION_SETTINGS[\s\S]*catalogContextWindow[\s\S]*limit - settings.reserveTokens[\s\S]*usage.contextTokens[\s\S]*estimated <= plan.threshold/,
  );
  assert.doesNotMatch(code(compactTrigger), /historyLimit|12_000/);
  assert.match(
    code(compactRetention),
    /retainedStart[\s\S]*tokens < keepRecentTokens[\s\S]*rows\[cut - 1\]/,
  );
  assert.match(
    code(compactSummary),
    /## 关键决策[\s\S]*previousSummary[\s\S]*<previous-summary>[\s\S]*summaryModel\.summarize[\s\S]*selectLlmProvider[\s\S]*requestChatText[\s\S]*await summarizeWithLlm[\s\S]*CONTEXT CHECKPOINT COMPACTION[\s\S]*ctx.llm.stream[\s\S]*compacted_through/,
  );
  assert.ok(
    compactSummary.some(({ file }) =>
      file.endsWith("dsh-compaction-basic/src/summarizer.ts"),
    ),
  );
  assert.match(
    code(watchdogLoop),
    /chatTimeout = 45_000[\s\S]*toolRunSignal[\s\S]*agent\.cancel[\s\S]*signal[\s\S]*first\.turn\.enqueue[\s\S]*agent\.whenIdle[\s\S]*tools.execute/,
  );
  assert.match(
    code(watchdogKey),
    /callKey[\s\S]*\.sort\(\)[\s\S]*beforeToolCall[\s\S]*prior\.count >= 2[\s\S]*block: true[\s\S]*terminate/,
  );
  assert.match(
    code(watchdogResult),
    /refreshableTools: .*read_history[\s\S]*afterToolCall[\s\S]*attempt\.result === text/,
  );
  assert.match(
    code(toolSummaryEvents),
    /toolProgress[\s\S]*tool\/call[\s\S]*toolStart[\s\S]*tool\/result[\s\S]*toolEnd[\s\S]*isError \? "failed" : "complete"/,
  );
  assert.match(
    code(toolSummaryRecords),
    /r\.id === item\.id[\s\S]*kind === "tool"/,
  );
  assert.match(
    code(toolSummaryGroups),
    /replyOffset[\s\S]*toolAction[\s\S]*工具调用 · [\s\S]*counts\.set/,
  );
  assert.match(
    code(toolSummaryHistory),
    /replyToolCalls[\s\S]*reply_records_json/,
  );
  assert.match(
    code(mcpDiscovery),
    /isActiveMcpServer[\s\S]*server\.headers[\s\S]*client\.connect[\s\S]*client\.listTools/,
  );
  assert.doesNotMatch(code(mcpDiscovery), /callTool/);
  assert.match(
    code(mcpPermissions),
    /weather\.query_weather[\s\S]*sameMcpConnection[\s\S]*allowedTools\.has\(tool\.name\)[\s\S]*readOnlyHint !== false/,
  );
  assert.match(
    code(mcpDeclaration),
    /mcp__[\s\S]*parameters: tool\.inputSchema/,
  );
  assert.match(
    code(mcpCall),
    /client\.callTool\([\s\S]*name: tool\.name, arguments: args[\s\S]*structuredContent[\s\S]*formatMcpToolResultText\(blocks\)[\s\S]*slice\(0, MCP_RESULT_LIMIT\)/,
  );

  for (const { file, start, end, code } of Object.values(
    chatExtensionSource,
  ).flat()) {
    const source = await readFile(
      resolve(import.meta.dirname, "../..", file),
      "utf8",
    );
    const lines = source.split(/\r?\n/).slice(start - 1, end);
    const indent = lines[0].length - code.split("\n")[0].length;
    assert.equal(
      lines.map((line) => line.slice(indent)).join("\n"),
      code,
      file,
    );
  }
});

test("上下文压缩原理直接展示六节摘要和三个进度子项，提供更新和拆分模板", async (t) => {
  const Principle = ChatExtensionPrinciple;
  const document = parseHtml(
    renderToStaticMarkup(
      createElement(Principle, {
        activeModel: {},
        extension: {
          name: "compact_context",
          defaults: { reserveTokens: 16384, keepRecentTokens: 20000 },
        },
      }),
    ),
  );
  const list = document.querySelector(
    '[role="tablist"][aria-label="结构化摘要模板"]',
  );
  assert.deepEqual(
    Array.from(list.querySelectorAll('[role="tab"]'), (tab) => tab.textContent),
    ["首次生成", "增量更新", "单轮拆分"],
  );
  const template = document.querySelector('[role="tabpanel"] pre').textContent;
  assert.deepEqual(template.match(/^#{2,3} .+$/gm), [
    "## 目标",
    "## 约束与偏好",
    "## 当前进度",
    "### 已完成",
    "### 进行中",
    "### 遇到的阻碍",
    "## 关键决策",
    "## 下一步计划",
    "## 关键上下文",
  ]);
  assert.match(template, /- \[x\][\s\S]*- \[ \]/);
});

test("catalog search matches any visible field and ignores case and surrounding spaces", () => {
  const tool = ["查看近期计划", "read_plans", "读取今天和三天计划中的任务"];
  for (const search of ["近期", "  READ_Pla ", "任务", "  ", ""]) {
    assert.ok(matchesCatalog(search, ...tool));
  }
  assert.equal(matchesCatalog("戒烟", ...tool), false);
  assert.equal(matchesCatalog(".*", ...tool), false);
});

test("更多按所选页面展示分组和横向标签，Agent 循环无需搜索框", async (t) => {
  const More = ChatMorePanel;
  function render(tab) {
    return renderToStaticMarkup(
      createElement(More, {
        visible: true,
        tab,
        onTabChange: () => {},
        editingScope: null,
        onEditingScopeChange: () => {},
        config: { roles: [], settings: null },
        schedule: { revision: 0 },
      }),
    );
  }
  const mcp = parseHtml(render("mcp"));
  const automation = mcp.querySelector('[role="tablist"]');
  assert.equal(automation.getAttribute("aria-label"), "插件");
  assert.deepEqual(
    Array.from(automation.querySelectorAll('[role="tab"]'), (el) =>
      el.textContent.trim(),
    ),
    ["MCP", "技能", "扩展", "定时任务", "角色", "性格"],
  );
  for (const [tab, label] of [
    ["roles", "角色"],
    ["personalities", "性格"],
  ]) {
    const page = parseHtml(render(tab));
    assert.equal(
      page.querySelector('[role="tablist"]').getAttribute("aria-label"),
      "插件",
    );
    assert.equal(
      page
        .querySelector('[role="tab"][aria-selected="true"]')
        .textContent.trim(),
      label,
    );
    assert.ok(page.querySelector(`input[aria-label="搜索${label}"]`));
  }
  assert.equal(
    automation.querySelector('[aria-selected="true"]').textContent.trim(),
    "MCP",
  );
  assert.ok(mcp.querySelector('input[aria-label="搜索 MCP 服务或工具"]'));

  const html = render("tools");
  const document = parseHtml(html);
  const lists = document.querySelectorAll('[role="tablist"]');
  assert.equal(lists.length, 1);
  assert.equal(lists[0].getAttribute("aria-label"), "能力");
  assert.notEqual(lists[0].getAttribute("aria-orientation"), "vertical");
  assert.deepEqual(
    Array.from(lists[0].querySelectorAll('[role="tab"]'), (el) =>
      el.textContent.trim(),
    ),
    ["工具", "感知范围", "Agent 循环", "运行时插件"],
  );
  const trigger = lists[0].previousElementSibling;
  assert.equal(trigger.getAttribute("aria-haspopup"), "menu");
  assert.equal(trigger.textContent.trim(), "能力");
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  assert.doesNotMatch(html, /返回聊天|四格计划，返回计划总览/);
  assert.ok(document.querySelector('input[aria-label="搜索工具"]'));
  assert.match(html, /<h1[^>]*>内置工具<\/h1>/);
  assert.equal(html.match(/<h1\b/g)?.length, 1);

  const context = parseHtml(render("context"));
  const status = context.querySelector(
    '[role="tabpanel"]:not([hidden]) [role="status"]',
  );
  assert.equal(status.textContent, "正在读取感知配置…");
  assert.ok(status.querySelector(".brand-mark"));
  assert.equal(context.querySelectorAll("h1").length, 1);
  assert.equal(document.querySelector("#context-heading"), null);

  const loop = parseHtml(render("agent-loop"));
  assert.equal(
    loop.querySelector('[role="tab"][aria-selected="true"]').textContent.trim(),
    "Agent 循环",
  );
  assert.equal(
    loop.querySelector('[role="tabpanel"]:not([hidden]) h1').textContent.trim(),
    "Agent 循环",
  );
  assert.equal(loop.querySelector('input[type="search"]'), null);

  const runtime = parseHtml(render("runtime-plugins"));
  assert.equal(
    runtime
      .querySelector('[role="tab"][aria-selected="true"]')
      .textContent.trim(),
    "运行时插件",
  );
  assert.equal(
    runtime
      .querySelector('[role="tabpanel"]:not([hidden]) h1')
      .textContent.trim(),
    "运行时插件",
  );
  assert.ok(runtime.querySelector('input[aria-label="搜索运行时插件"]'));

  const schedule = parseHtml(render("schedule"));
  const group = schedule.querySelector('[role="tablist"]');
  assert.equal(group.getAttribute("aria-label"), "插件");
  assert.equal(
    group.querySelector('[aria-selected="true"]').textContent.trim(),
    "定时任务",
  );
  assert.ok(schedule.querySelector('input[aria-label="搜索定时任务"]'));
});

test("运行时插件面板按可控性分组和筛选，点击查看详情并开关", () => {
  const calls = [];
  const catalog = {
    items: {
      cordis: "4.2.1",
      plugins: [
        {
          name: "AgentLoop",
          package: "@deepseek-ai/dsh-agent-loop",
          version: "0.3.0-rc.4",
          description: "驱动 Agent 循环：模型判断、调用工具、回填结果。",
          fixed: true,
          enabled: true,
        },
        {
          name: "SkillRegistry",
          package: "@deepseek-ai/dsh-skill",
          version: "0.3.0-rc.4",
          description: "收集、合并和解析可用技能，供技能列表和按需加载使用。",
          fixed: false,
          enabled: false,
        },
        {
          name: "llm-pi-ai",
          package: "@deepseek-ai/dsh-llm-pi-ai",
          version: "0.3.0-rc.4",
          description: "Pi 供应商适配器。",
          fixed: true,
          enabled: true,
        },
      ],
    },
    loadError: "",
    retry() {},
    saving: false,
    save: async (patch) => {
      calls.push(patch);
      return true;
    },
  };
  function render(search, extra = {}) {
    return parseHtml(
      renderToStaticMarkup(
        createElement(RuntimePluginsPanel, {
          visible: true,
          search,
          filter: "all",
          catalog,
          ...extra,
        }),
      ),
    );
  }
  function rows(page) {
    return Array.from(
      page.querySelectorAll('table[aria-label="运行时插件列表"] tbody tr'),
      (row) =>
        Array.from(row.querySelectorAll("td"), (cell) =>
          cell.textContent.trim(),
        ).slice(0, 2),
    ).filter((cells) => cells.length);
  }
  function groupLabels(page) {
    return Array.from(
      page.querySelectorAll(
        'table[aria-label="运行时插件列表"] tbody th[scope="rowgroup"]',
      ),
      (cell) => cell.textContent.replace(/\s+/g, " ").trim(),
    );
  }
  const page = render("");
  assert.equal(page.querySelector("h1").textContent.trim(), "运行时插件");
  assert.match(
    page.querySelector("header").textContent,
    /Cordis 4\.2\.1 · 已启用 2 \/ 3 个/,
  );
  assert.match(page.querySelector("header").textContent, /点击插件查看详情/);
  assert.deepEqual(
    Array.from(
      page.querySelectorAll('table[aria-label="运行时插件列表"] thead th'),
      (cell) => cell.textContent.trim(),
    ),
    ["插件", "说明", "启用"],
  );
  assert.doesNotMatch(
    page.querySelector("table").textContent,
    /@deepseek-ai|0\.3\.0-rc\.4/,
  );
  assert.deepEqual(groupLabels(page), [
    "可开关 1 项 · 开关立即生效，刷新后保持",
    "核心固定 2 项 · 由系统管理，不能在这里关闭",
  ]);
  assert.deepEqual(rows(page), [
    ["SkillRegistry", "收集、合并和解析可用技能，供技能列表和按需加载使用。"],
    ["AgentLoop", "驱动 Agent 循环：模型判断、调用工具、回填结果。"],
    ["llm-pi-ai", "Pi 供应商适配器。"],
  ]);
  assert.ok(
    page.querySelector(
      'button[aria-label="插件详情：SkillRegistry"][aria-haspopup="dialog"]',
    ),
  );
  const fixedSwitch = page.querySelector(
    '[role="switch"][aria-label="AgentLoop（核心固定，不可关闭）"]',
  );
  assert.equal(fixedSwitch.getAttribute("aria-disabled"), "true");
  assert.equal(fixedSwitch.getAttribute("aria-checked"), "true");
  const optionalSwitch = page.querySelector(
    '[role="switch"][aria-label="SkillRegistry"]',
  );
  assert.notEqual(optionalSwitch.getAttribute("aria-disabled"), "true");
  assert.equal(optionalSwitch.getAttribute("aria-checked"), "false");
  const saved = render("", { catalog: { ...catalog, saving: true } });
  assert.equal(
    saved
      .querySelector('[role="switch"][aria-label="SkillRegistry"]')
      .getAttribute("aria-disabled"),
    "true",
  );

  assert.deepEqual(rows(render("按需加载")), [
    ["SkillRegistry", "收集、合并和解析可用技能，供技能列表和按需加载使用。"],
  ]);
  assert.deepEqual(rows(render("dsh-llm-pi")), [
    ["llm-pi-ai", "Pi 供应商适配器。"],
  ]);
  assert.equal(rows(render("0.3.0-rc.4")).length, 3);
  assert.equal(rows(render("no-such-plugin")).length, 0);
  assert.match(render("no-such-plugin").body.textContent, /没有匹配的结果/);
  assert.deepEqual(
    rows(render("", { filter: "switchable" })).map(([name]) => name),
    ["SkillRegistry"],
  );
  assert.deepEqual(
    rows(render("", { filter: "fixed" })).map(([name]) => name),
    ["AgentLoop", "llm-pi-ai"],
  );

  const failed = render("", {
    catalog: {
      ...catalog,
      items: null,
      loadError: "运行时插件读取失败",
    },
  });
  assert.match(failed.body.textContent, /运行时插件读取失败/);
  assert.equal(failed.querySelector("button").textContent.trim(), "重试");
  assert.equal(
    renderToStaticMarkup(
      createElement(RuntimePluginsPanel, {
        visible: false,
        search: "",
        filter: "all",
        catalog,
      }),
    ),
    "",
  );

  renderDom(
    createElement(RuntimePluginsPanel, {
      visible: true,
      search: "",
      filter: "all",
      catalog,
    }),
  );
  // 列表里的开关直接生效，不会打开详情。
  fireEvent.click(screen.getByRole("switch", { name: "SkillRegistry" }));
  assert.deepEqual(calls, [{ name: "SkillRegistry", enabled: true }]);
  assert.equal(screen.queryByRole("dialog"), null);
  const fixed = screen.getByRole("switch", {
    name: "AgentLoop（核心固定，不可关闭）",
  });
  assert.equal(fixed.getAttribute("aria-disabled"), "true");
  fireEvent.click(fixed);
  assert.equal(calls.length, 1);

  // 点击插件行打开详情：用途、包名、版本、控制方式、状态和开关都在弹窗里。
  fireEvent.click(
    screen.getByRole("button", { name: "插件详情：SkillRegistry" }),
  );
  const dialog = screen.getByRole("dialog", { name: "SkillRegistry" });
  assert.match(dialog.textContent, /可开关/);
  assert.match(dialog.textContent, /已关闭/);
  assert.match(dialog.textContent, /@deepseek-ai\/dsh-skill/);
  assert.match(dialog.textContent, /0\.3\.0-rc\.4/);
  assert.match(dialog.textContent, /供技能列表和按需加载使用/);
  assert.match(dialog.textContent, /立即挂载或卸载插件/);
  const dialogSwitch = within(dialog).getByRole("switch", {
    name: "SkillRegistry",
  });
  assert.notEqual(dialogSwitch.getAttribute("aria-disabled"), "true");
  fireEvent.click(dialogSwitch);
  assert.deepEqual(calls, [
    { name: "SkillRegistry", enabled: true },
    { name: "SkillRegistry", enabled: true },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "关闭弹窗" }));
  assert.equal(screen.queryByRole("dialog"), null);

  fireEvent.click(screen.getByRole("button", { name: "插件详情：AgentLoop" }));
  const lockedDialog = screen.getByRole("dialog", { name: "AgentLoop" });
  assert.match(lockedDialog.textContent, /核心固定/);
  assert.match(lockedDialog.textContent, /已启用/);
  assert.match(lockedDialog.textContent, /@deepseek-ai\/dsh-agent-loop/);
  assert.match(lockedDialog.textContent, /由四格计划核心在启动时挂载/);
  const lockedSwitch = within(lockedDialog).getByRole("switch", {
    name: "AgentLoop（核心固定，不可关闭）",
  });
  assert.equal(lockedSwitch.getAttribute("aria-disabled"), "true");
  fireEvent.click(lockedSwitch);
  assert.equal(calls.length, 2);
});

test("运行时插件筛选位于顶部搜索框旁，筛选和计数随搜索变化", async () => {
  const requests = [];
  const plugins = [
    {
      name: "AgentLoop",
      package: "@deepseek-ai/dsh-agent-loop",
      version: "0.3.0-rc.4",
      description: "驱动 Agent 循环：模型判断、调用工具、回填结果。",
      fixed: true,
      enabled: true,
    },
    {
      name: "SkillRegistry",
      package: "@deepseek-ai/dsh-skill",
      version: "0.3.0-rc.4",
      description: "收集、合并和解析可用技能，供技能列表和按需加载使用。",
      fixed: false,
      enabled: true,
    },
    {
      name: "llm-pi-ai",
      package: "@deepseek-ai/dsh-llm-pi-ai",
      version: "0.3.0-rc.4",
      description: "Pi 供应商适配器。",
      fixed: true,
      enabled: true,
    },
  ];
  vi.stubGlobal("fetch", async (url, init) => {
    requests.push([url, init?.method ?? "GET"]);
    if (url === "/api/chat/runtime-plugins")
      return Response.json({ cordis: "4.2.1", plugins });
    return Response.json({ error: "未模拟" }, { status: 503 });
  });
  renderDom(
    createElement(ChatMorePanel, {
      visible: true,
      tab: "runtime-plugins",
      onTabChange: () => {},
      editingScope: null,
      onEditingScopeChange: () => {},
      config: { roles: [], settings: null },
      schedule: { revision: 0 },
      onUnauthorized: () => {},
    }),
  );
  const filterGroup = () =>
    document.querySelector(
      '[role="group"][aria-label="按控制方式筛选运行时插件"]',
    );
  const labels = () =>
    Array.from(filterGroup().querySelectorAll("button"), (button) =>
      button.textContent.replace(/\s+/g, " ").trim(),
    );
  const rowNames = () =>
    Array.from(
      document.querySelectorAll('table[aria-label="运行时插件列表"] tbody tr'),
      (row) => row.querySelector("td")?.textContent.trim(),
    ).filter(Boolean);
  const filter = await screen.findByRole("group", {
    name: "按控制方式筛选运行时插件",
  });
  const bar = document.querySelector(".ai-chat-catalog-bar");
  const search = bar.querySelector('input[aria-label="搜索运行时插件"]');
  assert.ok(bar.contains(filter));
  assert.ok(bar.contains(search));
  assert.ok(
    filter.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  assert.equal(
    document.querySelector(
      '[role="tabpanel"] [role="group"][aria-label="按控制方式筛选运行时插件"]',
    ),
    null,
  );
  assert.deepEqual(labels(), ["全部3", "可开关1", "核心固定2"]);
  assert.equal(
    filterGroup().querySelectorAll(".ai-chat-catalog-filter-indicator").length,
    1,
  );
  assert.ok(
    filterGroup().querySelector(
      'button[aria-pressed="true"] .ai-chat-catalog-filter-indicator',
    ),
  );
  assert.deepEqual(requests, [["/api/chat/runtime-plugins", "GET"]]);

  fireEvent.click(within(filter).getByRole("button", { name: /^可开关/ }));
  assert.deepEqual(rowNames(), ["SkillRegistry"]);
  assert.ok(
    filterGroup()
      .querySelector('button[aria-pressed="true"]')
      .textContent.replace(/\s+/g, " ")
      .trim()
      .startsWith("可开关"),
  );

  fireEvent.change(search, { target: { value: "Pi 供应商" } });
  assert.deepEqual(labels(), ["全部1", "核心固定1"]);
  assert.deepEqual(rowNames(), ["llm-pi-ai"]);
  assert.equal(
    filterGroup()
      .querySelector('button[aria-pressed="true"]')
      .textContent.replace(/\s+/g, " ")
      .trim(),
    "全部1",
  );

  fireEvent.change(search, { target: { value: "" } });
  assert.deepEqual(labels(), ["全部3", "可开关1", "核心固定2"]);
  assert.deepEqual(rowNames(), ["SkillRegistry"]);
});

test("内置工具的原理分别展示对应的调用参数、启用条件和执行源码", async (t) => {
  const Principle = ChatToolPrinciple;
  const cases = {
    read_plans: [
      [],
      "prepareBuiltInTools",
      /taskOrder[\s\S]*taskPlacement[\s\S]*slice\(0, 6\)/,
    ],
    create_plan: [
      ["title", "date", "bucket"],
      "allowCreate",
      /onCreate\(task\)[\s\S]*insertTask[\s\S]*db\.batch/,
    ],
    propose_reschedule: [
      ["moves"],
      'enabled("propose_reschedule")',
      /state: "pending"[\s\S]*version[\s\S]*db\.batch/,
    ],
    read_plan_board: [
      ["bucket", "done"],
      "prepareBoardTools",
      /loadBoard[\s\S]*taskPlacement[\s\S]*seen.set/,
    ],
    update_plan: [
      ["id", "title", "bucket", "importance", "tagIds", "mode"],
      "prepareBoardTools",
      /editPatch\(args, current, today\)[\s\S]*previewEdit[\s\S]*prepareTaskEdit[\s\S]*editStatement/,
    ],
    set_plan_completion: [
      ["id", "done"],
      "prepareBoardTools",
      /name === "set_plan_completion"[\s\S]*previewEdit[\s\S]*prepareTaskEdit[\s\S]*completed_at/,
    ],
    set_plan_state: [
      ["id", "state"],
      "prepareBoardTools",
      /state === "shelved"[\s\S]*shelveStatement[\s\S]*trashStatement[\s\S]*shelved_at=[\s\S]*deleted_at=/,
    ],
    create_plan_tag: [
      ["name", "color"],
      "prepareBoardTools",
      /scope: "plan"[\s\S]*insertTag/,
    ],
    set_recurring_cutoff: [
      ["cutoffTime"],
      "prepareBoardTools",
      /readCutoffTime[\s\S]*cutoffStatements/,
    ],
    read_quit_summary: [
      [],
      "prepareBuiltInTools",
      /avoided[\s\S]*saved[\s\S]*triggerStats/,
    ],
    read_history: [
      ["source", "keyword"],
      'enabled("read_history")',
      /sources\.includes[\s\S]*nextOffset[\s\S]*nextPage/,
    ],
    ls: [
      ["offset", "limit"],
      "prepareFileTools",
      /fileInfo[\s\S]*nextOffset[\s\S]*listAttachments/,
    ],
    grep: [
      ["path", "pattern"],
      "prepareFileTools",
      /grepLines[\s\S]*indexOf\(keyword\)/,
    ],
    read: [
      ["path", "page"],
      "prepareFileTools",
      /imageInput[\s\S]*readImage[\s\S]*readLines/,
    ],
  };
  assert.deepEqual(Object.keys(toolGuides).sort(), Object.keys(cases).sort());
  const source = (step) =>
    chatExtensionSource[step].map((s) => s.code).join("\n");
  for (const [name, [keys, gate, result]] of Object.entries(cases)) {
    const guide = toolGuides[name];
    const document = parseHtml(
      renderToStaticMarkup(
        createElement(Principle, { name, question: "示例问题", guide }),
      ),
    );
    assert.equal(
      document.querySelectorAll('button[aria-label^="查看源码"]').length,
      3,
      name,
    );
    const call = JSON.parse(document.querySelector("pre").textContent);
    assert.equal(call.name, name);
    if (!keys.length) assert.deepEqual(call.arguments, {});
    for (const key of keys) assert.ok(Object.hasOwn(call.arguments, key), name);
    assert.ok(source(guide.entry.step).includes(gate), name);
    assert.match(source(guide.result.step), result, name);
  }
});

test("内置工具默认合并为一张表，表头下拉菜单筛选分类，搜索时保留工具类型和开关", async (t) => {
  const Tools = AiChatToolsPanel;
  const items = [
    ["read_plans", "查看近期计划", "system"],
    ["read_quit_summary", "查看戒烟进度", "system"],
    ["ls", "列出附件", "attachments"],
    ["create_plan", "创建计划", "system"],
    ["propose_reschedule", "计划改期草案", "system"],
    ["read_history", "历史检索", "system"],
    ["new_tool", "新页面工具", "system"],
  ].map(([name, label, group]) => ({
    name,
    label,
    group,
    description: "",
    mode: name === "create_plan" ? "off" : "on_demand",
  }));
  const render = (search, tools = items) =>
    renderToStaticMarkup(
      createElement(Tools, {
        section: "tools",
        visible: true,
        search,
        catalog: { items: tools },
        config: { settings: null },
      }),
    );
  const html = render("");
  const document = parseHtml(html);
  assert.equal(document.querySelectorAll('[role="tablist"]').length, 0);
  const filter = document.querySelector('thead button[aria-haspopup="menu"]');
  assert.equal(filter.getAttribute("aria-label"), "工具分类：全部，7 项");
  assert.equal(filter.getAttribute("aria-expanded"), "false");
  assert.equal(document.querySelectorAll("table").length, 1);
  assert.deepEqual(
    Array.from(document.querySelectorAll("thead th"), (el) => el.textContent),
    ["工具名称", "英文名称", "全部分类", "标签", "说明", "启用"],
  );
  const groupTitles = (doc) =>
    Array.from(doc.querySelectorAll('tbody th[scope="rowgroup"]'), (th) =>
      th.textContent.trim(),
    );
  assert.deepEqual(groupTitles(document), [
    "计划总览 3 项",
    "戒烟 1 项",
    "历史 1 项",
    "界面感知 1 项",
    "会话附件 1 项",
  ]);
  const rows = document.querySelectorAll("tbody tr[data-group]");
  assert.equal(rows.length, items.length);
  assert.deepEqual(
    Array.from(rows, (row) => [
      row.children[0].textContent,
      row.children[1].textContent,
      row.children[2].textContent,
    ]),
    [
      ["查看近期计划", "read_plans", "界面感知 / 计划总览"],
      ["创建计划", "create_plan", "界面感知 / 计划总览"],
      ["计划改期草案", "propose_reschedule", "界面感知 / 计划总览"],
      ["查看戒烟进度", "read_quit_summary", "界面感知 / 戒烟"],
      ["历史检索", "read_history", "界面感知 / 历史"],
      ["新页面工具", "new_tool", "界面感知"],
      ["列出附件", "ls", "会话附件"],
    ],
  );
  rows.forEach((row) => {
    const cells = row.querySelectorAll("td");
    const label = cells[0].textContent;
    assert.equal(cells[3].textContent, "Tool");
    assert.equal(
      cells[5].querySelector('[role="switch"]').getAttribute("aria-label"),
      label,
    );
  });
  const heading = document.querySelector("header.sr-only");
  assert.equal(heading.querySelector("h1").textContent, "内置工具");
  assert.match(heading.textContent, /已启用 6 项，共 7 项/);
  assert.match(render("直接新增"), /工具详情：创建计划/);
  const filtered = render(" CREATE_Plan ");
  assert.deepEqual(groupTitles(parseHtml(filtered)), ["计划总览 1 项"]);
  assert.match(filtered, /已启用 6 项，共 7 项/);
  assert.match(filtered, /工具分类：全部，1 项/);
  assert.match(filtered, /工具详情：创建计划/);
  assert.doesNotMatch(filtered, /查看近期计划|会话附件/);
  assert.doesNotMatch(html, /系统能力|附件工具/);
  assert.match(render("界面感知"), /工具分类：全部，6 项/);
  const overview = render("界面感知 / 计划总览", [
    ...items,
    ...Object.entries(boardTools).map(([name, { label, description }]) => ({
      name,
      label,
      description,
      group: "system",
      mode: "off",
    })),
  ]);
  assert.match(overview, /工具分类：全部，9 项/);
  for (const { label } of Object.values(boardTools))
    assert.ok(overview.includes("工具详情：" + label), label);
  const attachments = render("会话附件");
  assert.doesNotMatch(attachments, /界面感知/);
  assert.match(attachments, /工具详情：列出附件/);
  assert.match(render("ls"), /工具详情：列出附件/);
  assert.match(render("无匹配工具"), /没有匹配的结果/);
});

test("计划总览确认卡区分同名任务，已执行或跨日的卡片不再显示确认按钮", async (t) => {
  const Card = PlanProposalCard;
  const render = (state, date = beijingDate()) =>
    renderToStaticMarkup(
      createElement(Card, {
        proposal: {
          kind: "board",
          date,
          state,
          changes: [1, 2].map((id) => ({
            id: String(id),
            title: "整理",
            location: `今天计划 · 第 ${id} 项 · ${date}`,
            preview: ["标为已完成"],
          })),
        },
      }),
    );
  assert.match(render("pending"), /第 1 项.*第 2 项.*确认执行/);
  assert.match(render("applied"), /已执行/);
  assert.doesNotMatch(render("applied"), /确认执行/);
  const expired = render("pending", "2020-01-01");
  assert.match(expired, /已失效/);
  assert.doesNotMatch(expired, /确认执行/);
});

test("固定工具显示在工具表格中，开关保持开启且不能关闭", () => {
  const items = [
    {
      name: "read_plans",
      label: "查看近期计划",
      group: "system",
      description: "",
      mode: "off",
    },
    {
      name: "skill",
      label: "加载技能",
      group: "fixed",
      description: "加载技能说明和参考文件",
      mode: "on_demand",
      fixed: true,
    },
    {
      name: "run_skill",
      label: "运行沙盒命令",
      group: "fixed",
      description: "在沙盒中生成文件",
      mode: "on_demand",
      fixed: true,
    },
  ];
  const render = (search) =>
    renderToStaticMarkup(
      createElement(AiChatToolsPanel, {
        section: "tools",
        visible: true,
        search,
        catalog: { items },
        config: { settings: null },
      }),
    );
  const html = render("");
  const document = parseHtml(html);
  assert.match(html, /已启用 2 项，共 3 项/);
  const rows = document.querySelectorAll('tbody tr[data-group="fixed"]');
  assert.equal(rows.length, 2);
  assert.deepEqual(
    Array.from(rows, (row) => [
      row.children[0].textContent,
      row.children[1].textContent,
      row.children[2].textContent,
    ]),
    [
      ["加载技能", "skill", "固定工具"],
      ["运行沙盒命令", "run_skill", "固定工具"],
    ],
  );
  rows.forEach((row) => {
    const control = row.querySelector('[role="switch"]');
    assert.ok(control);
    assert.equal(control.getAttribute("aria-checked"), "true");
    assert.equal(control.getAttribute("aria-disabled"), "true");
    assert.match(control.getAttribute("aria-label"), /固定工具，不可关闭/);
    assert.equal(row.querySelectorAll("td").length, 6);
  });
  assert.deepEqual(
    Array.from(document.querySelectorAll('tbody th[scope="rowgroup"]'), (th) =>
      th.textContent.trim(),
    ),
    ["计划总览 1 项", "固定工具 2 项"],
  );
  const filtered = render("run_skill");
  assert.match(filtered, /工具分类：全部，1 项/);
  assert.match(filtered, /工具详情：运行沙盒命令/);
  assert.equal(
    parseHtml(filtered).querySelectorAll('tbody tr[data-group="fixed"]').length,
    1,
  );
});

test("感知范围展示全局共用项和各页面关联，日记、长期记忆和主动关心留在扩展", async (t) => {
  const Tools = AiChatToolsPanel;
  const items = [
    { name: "watchdog", extension: { name: "watchdog" } },
    { name: "tool_summary", extension: { name: "tool_summary" } },
    { name: "compact_context", extension: { name: "compact_context" } },
    {
      name: "generate_title",
      extension: {
        name: "generate_title",
        prompt: "标题",
        defaultPrompt: "标题",
      },
    },
  ].map((tool) => ({
    ...tool,
    label: tool.name,
    description: "",
    mode: "auto",
  }));
  const catalog = { items };
  const config = {
    settings: {
      personality: "easygoing",
      mascotMemory: "想去海边",
      careTopics: ["旅行"],
    },
  };
  const options = perceptionCatalog(
    [{ name: "weekly-review", description: "每周复盘", enabled: true }],
    [
      ...items,
      {
        name: "read_plans",
        label: "查看近期计划",
        mode: "on_demand",
        description: "",
      },
    ],
    {
      mcpServers: {
        demo: {
          url: "https://private.test/mcp",
          displayName: "天气服务",
          headers: { Authorization: "private-secret" },
        },
      },
    },
  );
  assert.equal(new Set(options.map(({ id }) => id)).size, options.length);
  assert.doesNotMatch(JSON.stringify(options), /private-secret|private.test/);
  const scopes = {
    global: ["builtin:four-plans", "context:runtime"],
    board: ["context:runtime", "tool:read_plans", "extension:compact_context"],
    chat: ["skill:weekly-review", "mcp:demo"],
  };
  function render(search = "") {
    return parseHtml(
      renderToStaticMarkup(
        createElement(PerceptionOverview, {
          search,
          scopes,
          options,
          onEdit() {},
        }),
      ),
    );
  }
  const titles = (result, selector) =>
    Array.from(result.querySelectorAll(selector), (el) => el.textContent);
  const page = render();
  const global = 'table[aria-label="全局感知"]';
  const rows = 'table[aria-label="页面感知配置"]';
  const headings = (result) =>
    titles(result, rows + " .perception-pages .perception-scope");
  const moduleGroups = (result) =>
    Array.from(
      result.querySelectorAll(rows + " .perception-group"),
      (group) => ({
        title: group.querySelector(".perception-group-title").textContent,
        count: group.querySelector(".perception-group-count").textContent,
        expanded: group
          .querySelector(".perception-group-toggle")
          .getAttribute("aria-expanded"),
      }),
    );
  assert.match(page.querySelector(global).textContent, /全局.*2 项.*配置/);
  assert.deepEqual(titles(page, '[role="tab"]'), [
    "全部页面36",
    "单独配置2",
    "沿用全局34",
  ]);
  assert.deepEqual(moduleGroups(page), [
    { title: "计划", count: "5 个页面", expanded: "true" },
    { title: "AI 与助手", count: "4 个页面", expanded: "true" },
    { title: "健康", count: "7 个页面", expanded: "true" },
    { title: "记录与生活", count: "9 个页面", expanded: "true" },
    { title: "更多", count: "10 个页面", expanded: "true" },
    { title: "设置", count: "1 个页面", expanded: "true" },
  ]);
  assert.equal(
    page.querySelectorAll(
      rows + ' .perception-group-pages[data-slot="collapsible-content"]',
    ).length,
    6,
  );
  assert.deepEqual(
    Array.from(page.querySelectorAll(".perception-toggle"), (toggle) =>
      toggle.getAttribute("aria-label"),
    ),
    ["全局", "计划总览", "AI 聊天"],
  );
  assert.deepEqual(headings(page).sort(), Object.values(productPages).sort());
  for (const name of ["全局", ...Object.values(productPages)]) {
    const details = page.querySelector(`button[aria-label="${name}配置"]`);
    assert.equal(details.textContent.trim(), "配置");
    assert.equal(details.querySelector("svg"), null);
    assert.equal(details.hasAttribute("aria-haspopup"), false);
  }
  const row = (name) =>
    page.querySelector(`button[aria-label="${name}配置"]`).closest("tr")
      .textContent;
  assert.match(row("计划总览"), /单独配置.*4 项/);
  assert.match(row("AI 聊天"), /单独配置.*4 项/);
  assert.match(row("多云对话"), /沿用全局.*2 项/);
  assert.equal(page.querySelector('[role="switch"], textarea'), null);
  for (const search of [
    "全局感知",
    "项目手册",
    "four-plans",
    " runtime context ",
  ]) {
    assert.ok(render(search).querySelector(global));
    assert.deepEqual(headings(render(search)), []);
  }
  for (const search of ["计划总览", "read_plans", "compact_context"]) {
    assert.deepEqual(headings(render(search)), ["计划总览"]);
  }
  assert.deepEqual(
    moduleGroups(render("计划总览")).map(({ title, count }) => [title, count]),
    [["计划", "1 个页面"]],
  );
  for (const search of ["AI 聊天", "每周复盘", "天气服务"]) {
    assert.deepEqual(headings(render(search)), ["AI 聊天"]);
  }
  assert.match(markup(render("private-secret")), /没有匹配的结果/);

  const Editor = PerceptionEditor;
  const detail = (query) =>
    parseHtml(
      renderToStaticMarkup(
        createElement(Editor, {
          scope: "board",
          scopes,
          options,
          query,
          onSave() {},
        }),
      ),
    );
  const settings = detail("");
  assert.equal(settings.querySelector("h1").textContent, "计划总览");
  assert.ok(settings.querySelector("h1").classList.contains("sr-only"));
  assert.equal(settings.querySelector("header"), null);
  assert.equal(settings.querySelector('[aria-label="返回感知范围"]'), null);
  assert.doesNotMatch(markup(settings), /本页另选|全局共用 \d+ 项/);
  const toolbar = settings.querySelector(".perception-toolbar");
  assert.ok(toolbar.querySelector(".perception-filters"));
  const actions = toolbar.querySelector(".perception-toolbar-actions");
  assert.ok(actions.querySelector('[aria-label="能力类别"]'));
  const actionText = actions.textContent;
  assert.ok(actionText.indexOf("全部类别") < actionText.indexOf("仅用全局"));
  assert.ok(actionText.indexOf("仅用全局") < actionText.indexOf("保存配置"));
  assert.equal(settings.querySelector('[role="dialog"]'), null);
  const option = (name) =>
    settings.querySelector(`[role="checkbox"][aria-label="${name}"]`);
  assert.equal(option("四格计划").getAttribute("aria-checked"), "true");
  assert.equal(option("运行时上下文").getAttribute("aria-checked"), "true");
  assert.ok(
    option("运行时上下文").hasAttribute("disabled") ||
      option("运行时上下文").getAttribute("aria-disabled") === "true",
  );
  assert.equal(option("查看近期计划").getAttribute("aria-checked"), "true");
  assert.equal(option("weekly-review").getAttribute("aria-checked"), "false");
  assert.equal(
    detail("每周复盘").querySelectorAll('[role="checkbox"]').length,
    1,
  );
  assert.match(markup(detail("无匹配项")), /没有匹配的能力/);
  function renderExtensions(
    search = "",
    toolCatalog = catalog,
    state = config,
  ) {
    return parseHtml(
      renderToStaticMarkup(
        createElement(Tools, {
          section: "extensions",
          visible: true,
          search,
          catalog: toolCatalog,
          reminders: {
            settings: {
              enabled: false,
              quitFollowupEnabled: true,
              defaultAdvance: 5,
              webhookUrl: "https://example.org/hook",
              webhookSecret: "private-secret",
            },
          },
          config: { ...state, available: [] },
        }),
      ),
    );
  }
  const extensions = renderExtensions();
  assert.deepEqual(titles(extensions, "h2"), ["用户扩展", "系统扩展"]);
  const userExtensions = [
    "飞书机器人提醒",
    "AI 戒烟劝告",
    "长期记忆",
    "主动关心",
  ];
  assert.deepEqual(
    titles(extensions, '[aria-label="用户扩展"] h3'),
    userExtensions,
  );
  assert.match(markup(extensions), /仅戒烟回访/);
  assert.doesNotMatch(markup(extensions), /example.org|private-secret/);
  assert.equal(
    extensions
      .querySelector('[aria-label="允许主动关心"]')
      .getAttribute("aria-checked"),
    "false",
  );
  assert.doesNotMatch(markup(extensions), /想去海边|旅行/);
  for (const name of ["长期记忆", "主动关心"]) {
    assert.ok(
      extensions.querySelector(
        `button[aria-label="扩展详情：${name}"][aria-haspopup="dialog"]`,
      ),
    );
  }
  for (const [search, expected] of [
    ["用户扩展", userExtensions],
    ["戒烟", ["飞书机器人提醒", "AI 戒烟劝告"]],
    ["海边", ["长期记忆"]],
    [" Memory ", ["长期记忆"]],
    ["旅行", ["主动关心"]],
    ["关心频率", ["主动关心"]],
  ]) {
    const result = renderExtensions(search);
    assert.deepEqual(titles(result, "h2"), ["用户扩展"]);
    assert.deepEqual(titles(result, "h3"), expected);
    assert.doesNotMatch(markup(result), /没有匹配的结果/);
  }
  const system = renderExtensions("系统扩展");
  assert.deepEqual(titles(system, "h2"), ["系统扩展"]);
  const diaries = ["多云日记", "我的日记"];
  assert.deepEqual(titles(system, "h3"), [
    ...items.map((item) => item.label),
    ...diaries,
  ]);
  const diaryList = renderExtensions("日记");
  assert.deepEqual(titles(diaryList, "h2"), ["系统扩展"]);
  assert.deepEqual(titles(diaryList, "h3"), diaries);
  assert.doesNotMatch(markup(diaryList), /没有匹配的结果/);
  assert.match(markup(diaryList), /助手配置/);
  const diarySwitch = (page, label) =>
    page.querySelector(`[role="switch"][aria-label="${label}"]`);
  assert.equal(
    diarySwitch(diaryList, "多云日记").getAttribute("aria-checked"),
    "true",
  );
  assert.equal(
    diarySwitch(diaryList, "我的日记").getAttribute("aria-checked"),
    "false",
  );
  assert.equal(
    diarySwitch(diaryList, "我的日记").getAttribute("aria-disabled"),
    "true",
  );
  const authorized = renderExtensions("我的日记", catalog, {
    settings: { personalDiaryAccess: true, carePersonalDiary: true },
  });
  assert.deepEqual(titles(authorized, "h3"), ["我的日记"]);
  const personal = diarySwitch(authorized, "我的日记");
  assert.notEqual(personal.getAttribute("aria-disabled"), "true");
  assert.equal(personal.getAttribute("aria-checked"), "true");
  assert.doesNotMatch(markup(authorized), /需先在/);
  const failed = renderExtensions(
    "多云日记",
    { items: null, loadError: "工具读取失败" },
    { settings: { careDiary: false } },
  );
  assert.deepEqual(titles(failed, "h3"), ["多云日记"]);
  assert.equal(
    diarySwitch(failed, "多云日记").getAttribute("aria-checked"),
    "false",
  );
  for (const search of ["普通计划", "持久计划"])
    assert.match(markup(renderExtensions(search)), /没有匹配的结果/);
  for (const search of ["清醒提醒", "测试生成", "帮我缓一缓"]) {
    const result = renderExtensions(search);
    assert.deepEqual(titles(result, "h2"), ["用户扩展"]);
    assert.deepEqual(titles(result, "h3"), ["AI 戒烟劝告"]);
    assert.doesNotMatch(markup(result), /没有匹配的结果/);
  }
  for (const search of ["飞书提醒", " WebHook ", "戒烟回访"]) {
    const result = renderExtensions(search);
    assert.deepEqual(titles(result, "h2"), ["用户扩展"]);
    assert.deepEqual(titles(result, "h3"), ["飞书机器人提醒"]);
    assert.ok(
      result.querySelector(
        'button[aria-label="扩展详情：飞书机器人提醒"][aria-haspopup="dialog"]',
      ),
    );
    assert.doesNotMatch(markup(result), /没有匹配的结果/);
  }
  assert.deepEqual(
    titles(
      renderExtensions("用户扩展", { items: null, loadError: "工具读取失败" }),
      "h3",
    ),
    userExtensions,
  );
  const adviceSwitch = '[role="switch"][aria-label="启用 AI 戒烟劝告"]';
  assert.ok(extensions.querySelector(adviceSwitch));
  assert.equal(
    renderExtensions("generate_title").querySelector(adviceSwitch),
    null,
  );
  assert.match(markup(renderExtensions("不存在的扩展")), /没有匹配的结果/);
  const labels = Array.from(
    extensions.querySelectorAll('[data-slot="card-title"] [data-slot="badge"]'),
    (badge) => badge.textContent,
  );
  assert.deepEqual(labels, [
    "Webhook",
    "AI",
    "Memory",
    "AI",
    "Guardrail",
    "Observability",
    "Context Management",
    "Prompt",
    "Context",
    "Context",
  ]);
  const card = Array.from(extensions.querySelectorAll("li")).find((el) =>
    el.textContent.includes("tool_summary"),
  );
  assert.match(card.textContent, /始终启用/);
  assert.equal(card.querySelector('[role="switch"]'), null);
});

test("role cards show the saved selection beside the name and keep editing separate from the switch", async (t) => {
  const Roles = AiChatRolesPanel;
  const role = {
    id: "custom_writer",
    name: "写作教练",
    description: "润色文章",
    instructions: "保留作者的语气。",
  };
  for (const enabled of [true, false]) {
    const html = renderToStaticMarkup(
      createElement(Roles, {
        visible: true,
        search: "",
        selectedRoleId: role.id,
        roles: [{ ...role, enabled }],
      }),
    );
    assert.match(html, />System Prompt<\/span>/);
    const heading = html.match(/<h3[^>]*>(.*?)<\/h3>/s)?.[1];
    assert.equal(
      heading?.replace(/<[^>]+>/g, ""),
      enabled ? "写作教练已选中" : "写作教练已选中 · 已停用",
    );
    assert.match(
      html,
      /<button[^>]*aria-label="编辑角色：写作教练"[^>]*><\/button>/,
    );
    assert.match(html, /role="switch"[^>]*aria-label="启用角色：写作教练"/);
    assert.doesNotMatch(html, /data-slot="card-footer"/);
  }
});

test("MCP offers a single connection alongside batch editing", async (t) => {
  const Panel = McpConfigPanel;
  const html = renderToStaticMarkup(
    createElement(Panel, {
      visible: true,
      search: "",
      mcpCatalog: { items: null },
    }),
  );
  assert.match(html, /连接 MCP/);
  assert.match(html, /批量编辑/);
});

test("MCP 原理用固定示例区分工具发现、授权、模型声明和远程调用", async (t) => {
  const Principle = McpPrinciple;
  const document = parseHtml(renderToStaticMarkup(createElement(Principle)));
  const steps = Array.from(document.querySelectorAll("h3"));
  assert.equal(steps.length, 4);
  for (const heading of steps) {
    assert.equal(
      heading.parentElement.querySelector("button")?.getAttribute("aria-label"),
      "查看源码 · " + heading.textContent,
    );
  }
  const text = Array.from(
    document.querySelectorAll("p"),
    (p) => p.textContent,
  ).join(" ");
  assert.match(
    text,
    /tools\/list.*读写未标明.*mcp__weather__weather_query_weather.*杭州.*tools\/call.*weather\.query_weather/,
  );
});

test("MCP cards show the full tool count even when search matches just one tool", async (t) => {
  const Card = McpServerCard;
  const config = {
    mcpServers: {
      notes: { url: "https://notes.test/mcp", allowedTools: ["read_note"] },
    },
  };
  const render = (catalog, search = "") => {
    const [entry] = searchMcpServers(config, search, { notes: catalog });
    return renderToStaticMarkup(createElement(Card, { entry, saving: false }));
  };
  const html = render(
    {
      tools: [
        { name: "read_note", description: "按编号检索笔记" },
        { name: "edit_note", readOnlyHint: false },
      ],
    },
    "编号",
  );
  assert.match(html, />MCP<\/span>/);
  assert.match(html, /2 个工具/);
  assert.match(html, /aria-label="查看 notes 的工具详情"/);
  assert.match(html, /role="switch"[^>]*aria-label="启用notes"/);
  assert.doesNotMatch(
    html,
    /read_note|edit_note|检索笔记|role="checkbox"|已选|notes\.test/,
  );
  assert.match(render({ tools: [] }), /0 个工具/);
  const failed = render({ tools: [], error: "未能连接" });
  assert.match(failed, /读取工具失败/);
  assert.doesNotMatch(failed, /0 个工具/);
  config.mcpServers.notes.enabled = false;
  assert.match(render(undefined), /已停用/);
  config.mcpServers.notes.displayName = "团队笔记";
  config.mcpServers.notes.description = "检索会议纪要";
  for (const search of ["团队", "纪要", "notes"]) {
    const card = render(undefined, search);
    assert.match(card, /aria-label="查看 团队笔记 的工具详情"/);
    assert.match(card, /检索会议纪要/);
  }
});

test("MCP search includes effective authorizations and leaves the full draft intact", () => {
  const draft = {
    mcpServers: {
      weather: { url: "https://pianam.cn/weather-mcp/mcp" },
      notes: {
        type: "streamable-http",
        url: "https://office.example.com/mcp",
        allowedTools: ["get_note", "list_books"],
        enabled: false,
        headers: { Authorization: "private-header" },
      },
      local: { command: "example", env: { KEY: "private-env" } },
      events: { type: "sse", url: "https://example.com/events" },
    },
  };
  const config = parseMcpConfig(JSON.stringify(draft));
  const names = (search) =>
    searchMcpServers(config, search).map(({ name }) => name);
  assert.deepEqual(names(" QUERY_WEATHER "), ["weather"]);
  assert.deepEqual(names("notes"), ["notes"]);
  assert.deepEqual(names("office"), ["notes"]);
  assert.deepEqual(names("BOOKS"), ["notes"]);
  assert.deepEqual(names("stdio"), ["local"]);
  assert.deepEqual(names("SSE"), ["events"]);
  assert.deepEqual(names("private"), []);
  assert.deepEqual(names(""), Object.keys(draft.mcpServers));
  assert.deepEqual(config, draft);
});

test("MCP JSON contains only connection settings, with permissions bound to the same service", () => {
  const notes = {
    url: "https://example.com/notes",
    headers: { "X-Space": "one", "X-Key": "key" },
  };
  const disabled = { ...notes, enabled: false, allowedTools: ["get_note"] };
  const local = { command: "notes", args: ["--stdio"] };
  const saved = {
    $schema: "https://example.com/schema",
    mcpServers: { notes: disabled, local },
  };
  const json = mcpConnections(saved);
  assert.deepEqual(json, {
    $schema: saved.$schema,
    mcpServers: { notes, local },
  });
  assert.deepEqual(applyMcpConnections(JSON.stringify(json), saved), saved);
  assert.equal(pendingMcpConnections(saved, {}), undefined);
  const changed = (name, connection) =>
    applyMcpConnections(
      JSON.stringify({ mcpServers: { [name]: connection } }),
      saved,
    ).mcpServers[name];
  assert.deepEqual(
    changed("notes", {
      ...notes,
      headers: { "X-Key": "key", "X-Space": "one" },
    }),
    disabled,
  );
  assert.deepEqual(changed("other", notes), notes);
  for (const server of [
    { ...notes, url: "https://other.test/mcp" },
    { ...notes, headers: { "X-Key": "different" } },
    { ...notes, type: "sse" },
  ])
    assert.deepEqual(changed("notes", server), server);
  assert.deepEqual(
    changed("other", { ...notes, allowedTools: ["write"] }),
    notes,
  );
});

test("connecting and editing MCP use one service key and never import tool permissions", () => {
  const notes = { url: "https://notes.test/mcp" };
  const books = { url: "https://books.test/mcp" };
  const saved = {
    mcpServers: { notes: { ...notes, allowedTools: ["read_note"] } },
  };
  const draft = (mcpServers, name) =>
    parseMcpServerDraft(JSON.stringify({ mcpServers }), saved, name);
  assert.deepEqual(
    draft({ books: { ...books, enabled: false, allowedTools: ["write"] } }),
    { name: "books", server: books },
  );
  assert.throws(() => draft({ notes: books }), /「notes」已存在/);
  for (const invalid of [{}, { notes, books }])
    assert.throws(() => draft(invalid), /一个服务/);
  assert.deepEqual(draft({ notes }, "notes"), {
    name: "notes",
    server: saved.mcpServers.notes,
  });
  assert.throws(() => draft({ books }, "notes"), /只能编辑「notes」/);
  for (const name of [undefined, "notes"])
    assert.throws(() => draft({ notes: { url: "invalid" } }, name), /地址/);
  assert.deepEqual(saved.mcpServers, {
    notes: { ...notes, allowedTools: ["read_note"] },
  });
});

test("editing a single MCP connection shows only that service and keeps the rest of the configuration", () => {
  const notes = {
    url: "https://notes.test/mcp",
    headers: { "X-Space": "team" },
  };
  const other = {
    url: "https://other.test/mcp",
    headers: { Authorization: "private" },
    enabled: false,
    allowedTools: ["list"],
  };
  const saved = {
    $schema: "https://example.com/schema",
    mcpServers: { notes: { ...notes, allowedTools: ["get_note"] }, other },
  };
  const edit = (mcpServers) =>
    applyMcpConnections(JSON.stringify({ mcpServers }), saved, "notes");
  const json = mcpConnections(saved, "notes");
  assert.deepEqual(json, { mcpServers: { notes } });
  assert.deepEqual(edit(json.mcpServers), saved);
  const changed = { ...notes, url: "https://updated.test/mcp" };
  assert.deepEqual(edit({ notes: changed }), {
    $schema: saved.$schema,
    mcpServers: { notes: changed, other },
  });
  for (const invalid of [{}, { other }, { notes, other }])
    assert.throws(() => edit(invalid), /只能编辑「notes」/);
  assert.deepEqual(saved.mcpServers.notes.allowedTools, ["get_note"]);
  saved.mcpServers.notes.enabled = false;
  const disabled = edit({ notes: changed });
  assert.deepEqual(disabled.mcpServers.notes, { ...changed, enabled: false });
  assert.equal(pendingMcpConnections(disabled, {}), undefined);
});

test("MCP display fields stay with the server key and out of connection JSON and discovery", () => {
  const info = { displayName: "天气", description: "查询城市天气" };
  const remote = { url: "https://weather.test/mcp" };
  const local = { command: "example" };
  const config = {
    mcpServers: {
      weather: { ...remote, ...info, allowedTools: ["forecast"] },
      local: { ...local, displayName: "本地" },
    },
  };
  const source = mcpConnections(config);
  assert.deepEqual(source.mcpServers, { weather: remote, local });
  const single = { mcpServers: { weather: remote } };
  assert.deepEqual(mcpConnections(config, "weather"), single);
  assert.deepEqual(pendingMcpConnections(config, {}), single);
  const changed = { url: "https://new.test/mcp" };
  for (const key of ["weather", undefined]) {
    const draft = key ? single : source;
    draft.mcpServers.weather = changed;
    const saved = applyMcpConnections(JSON.stringify(draft), config, key);
    assert.deepEqual(saved.mcpServers.weather, { ...changed, ...info });
    assert.deepEqual(saved.mcpServers.local, config.mcpServers.local);
  }
});

test("MCP discovers enabled HTTP services without leaking permissions or contacting other transports", () => {
  const active = {
    url: "https://notes.test/mcp",
    headers: { "X-Space": "team" },
  };
  const config = {
    mcpServers: {
      active: { ...active, allowedTools: [], enabled: true },
      disabled: { url: "https://off.test/mcp", enabled: false },
      events: { type: "sse", url: "https://events.test/sse" },
      local: { command: "mcp" },
    },
  };
  assert.deepEqual(pendingMcpConnections(config, {}), {
    mcpServers: { active },
  });
  const catalog = {
    active: {
      tools: [
        {
          name: "lookup",
          title: "查阅资料",
          description: "在知识库中查找内容",
        },
        { name: "summary", description: "生成摘要" },
      ],
    },
  };
  for (const search of [" LOOKUP ", "查阅", "知识库"]) {
    const results = searchMcpServers(config, search, catalog);
    assert.deepEqual(
      results.map(({ name }) => name),
      ["active"],
    );
    assert.deepEqual(results[0].allowed, []);
    assert.deepEqual(results[0].matches, [catalog.active.tools[0]]);
    assert.equal(results[0].catalog.tools.length, 2);
  }
  assert.equal(
    searchMcpServers(config, "active", catalog)[0].matches,
    undefined,
  );
  config.mcpServers.active.allowedTools.push("removed_tool");
  assert.deepEqual(searchMcpServers(config, "removed_tool", catalog), []);
  assert.equal(pendingMcpConnections(config, catalog), undefined);
  config.mcpServers.other = { url: "https://other.test/mcp" };
  assert.deepEqual(pendingMcpConnections(config, catalog), {
    mcpServers: { other: config.mcpServers.other },
  });
  const failed = { other: { tools: [], error: "读取工具失败" } };
  assert.equal(
    pendingMcpConnections(config, { ...catalog, ...failed }),
    undefined,
  );
  assert.deepEqual(pendingMcpConnections(config, failed), {
    mcpServers: { active },
  });
});

test("MCP OAuth connection changes keep auth in drafts and clear old tool grants", () => {
  const oauth = {
    url: "https://four-plans.test/mcp",
    auth: "oauth",
  };
  const saved = {
    mcpServers: { artifacts: { ...oauth, allowedTools: ["Artifact"] } },
  };
  assert.deepEqual(mcpConnections(saved), { mcpServers: { artifacts: oauth } });
  // Removing OAuth or changing its URL is a connection change: the old
  // tool grant must not be carried over.
  for (const changed of [
    { url: oauth.url },
    { url: "https://other.test/mcp", auth: "oauth" },
  ]) {
    const next = applyMcpConnections(
      JSON.stringify({ mcpServers: { artifacts: changed } }),
      saved,
    );
    assert.deepEqual(next.mcpServers.artifacts, changed);
  }
  // Same connection keeps the saved grant.
  const kept = applyMcpConnections(
    JSON.stringify({ mcpServers: { artifacts: oauth } }),
    saved,
  );
  assert.deepEqual(kept.mcpServers.artifacts, saved.mcpServers.artifacts);
});
