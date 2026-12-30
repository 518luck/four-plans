import assert from "node:assert/strict";
import { test } from "vitest";
import { completion, disableChatTitles } from "./chat-fixture.mjs";
import { boardTools } from "../../shared/boardTools.ts";
import { productPages } from "../../shared/productContext.ts";
import { fixture } from "./fixture.mjs";

const toolsPath = "/api/chat/tools";
const skillsPath = "/api/chat/skills";
const model = "fixture-model";
const sendPath = "/api/chat/send";
const binding = { providerId: "fixture", model };
const names = (body) =>
  body.tools?.map(({ function: tool }) => tool.name) ?? [];

async function json(f, method, path, body, expected = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, expected, await response.clone().text());
  return response.json();
}

async function setup(f) {
  await f.setup();
  await disableChatTitles(f);
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: model,
  });
}

test("产品技能目录和提问页面只随本轮上下文发送，页面标识不授予工具权限", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      return completion("收到", body);
    },
  });
  await setup(f);
  const send = (extra, status = 200) =>
    json(
      f,
      "POST",
      sendPath,
      { ...binding, content: "能做什么", ...extra },
      status,
    );
  for (const page of ["自定义页面指令", "constructor", ["board"], null])
    await send({ page }, 400);
  assert.equal(requests.length, 0);

  const { userMessage } = await send({ space: "mascot", page: "context" });
  assert.equal(userMessage.content, "能做什么");
  const system = () => requests.at(-1).messages[0].content;
  assert.ok(system().includes(`提问页面：${productPages.context}`));
  assert.match(system(), /北京时间：2026-10-13 09:00/);
  assert.match(system(), /"name":"four-plans"/);
  assert.doesNotMatch(system(), /references\/|计划总览按今天|按主题读取/);
  const tools = names(requests.at(-1));

  await send({ space: "mascot", page: "agent-loop" });
  assert.match(system(), /提问页面：更多 → 能力 → Agent 循环/);
  assert.ok(!system().includes(`提问页面：${productPages.context}`));
  assert.deepEqual(names(requests.at(-1)), tools);

  await send({ space: "mascot" });
  assert.ok(system().includes(`提问页面：${productPages.mascot}`));
  assert.ok(!system().includes(`提问页面：${productPages.context}`));
  assert.deepEqual(names(requests.at(-1)), tools);
  await send({ space: "chat" });
  assert.ok(system().includes(`提问页面：${productPages.chat}`));

  await send({ space: "mascot", page: "board", includeContext: false });
  assert.doesNotMatch(system(), /提问页面：|北京时间：2026-10-13 09:00/);
  assert.doesNotMatch(system(), /"name":"four-plans"/);
  assert.deepEqual(names(requests.at(-1)), []);
});

test("built-in tools only read records on demand and disappear from the next turn when off", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      if (body.tools?.length && body.messages.at(-1).content === "纯文本")
        return Response.json(
          { error: { message: "Tool calling is not supported" } },
          { status: 400 },
        );
      const last = body.messages.at(-1);
      const tools =
        last.role === "user" && last.content === "查看记录"
          ? names(body)
              .filter(
                (name) => name === "read_plans" || name === "read_quit_summary",
              )
              .slice(0, 1)
          : [];
      return completion("已回复", body, tools);
    },
  });
  const modes = async () =>
    (await json(f, "GET", toolsPath)).tools.map(({ name, mode }) => [
      name,
      mode,
    ]);
  const set = (name, mode, status) =>
    json(f, "PATCH", toolsPath, { name, mode }, status);
  const send = (extra = {}) =>
    json(f, "POST", sendPath, {
      ...binding,
      content: "查看记录",
      ...extra,
    });
  await json(f, "GET", toolsPath, undefined, 401);
  await set("read_plans", "off", 401);
  await setup(f);
  await set("skill", "off", 400);
  await set("run_skill", "off", 400);
  await set("tool_summary", "off", 400);
  await set("read_plans", "invalid", 400);
  await json(
    f,
    "PATCH",
    toolsPath,
    { name: "read_plans", mode: "off", read: "x" },
    400,
  );
  assert.deepEqual(await modes(), [
    ["read_plans", "on_demand"],
    ["read_quit_summary", "on_demand"],
    ["create_plan", "off"],
    ["read_history", "on_demand"],
    ["propose_reschedule", "on_demand"],
    ...Object.keys(boardTools).map((name) => [name, "off"]),
    ["ls", "on_demand"],
    ["grep", "on_demand"],
    ["read", "on_demand"],
    ["generate_title", "off"],
    ["compact_context", "auto"],
    ["watchdog", "auto"],
    ["tool_summary", "auto"],
    ["skill", "on_demand"],
    ["run_skill", "on_demand"],
  ]);
  const { tools } = await json(f, "GET", toolsPath);
  assert.deepEqual(
    tools.find((tool) => tool.name === "tool_summary").extension,
    {
      name: "tool_summary",
    },
  );
  const namesInGroup = (group) =>
    tools.filter((tool) => tool.group === group).map((tool) => tool.name);
  assert.deepEqual(namesInGroup("system"), [
    "read_plans",
    "read_quit_summary",
    "create_plan",
    "read_history",
    "propose_reschedule",
    ...Object.keys(boardTools),
  ]);
  assert.deepEqual(namesInGroup("attachments"), ["ls", "grep", "read"]);
  assert.deepEqual(namesInGroup("fixed"), ["skill", "run_skill"]);
  assert.deepEqual(
    tools.filter((tool) => tool.fixed).map(({ name, label }) => [name, label]),
    [
      ["skill", "加载技能说明"],
      ["run_skill", "运行沙盒任务"],
    ],
  );
  await set("read_plans", "context", 400);
  await f.create("today", "2026-10-13", "准备项目说明");
  await json(f, "PUT", "/api/quit/profile", {
    startedAt: "2026-10-10T00:00:00Z",
    cigarettesPerDay: 20,
    cigarettesPerPack: 20,
    pricePerPack: 24,
  });
  const { session } = await send({ content: "你好" });
  assert.equal(requests.length, 1);
  assert.deepEqual(names(requests[0]), [
    "skill",
    "read_plans",
    "read_quit_summary",
  ]);
  assert.doesNotMatch(JSON.stringify(requests[0]), /准备项目说明|本轮无烟：/);

  // Existing preferences keep off, while a previously attached record becomes on-demand.
  await f.db
    .prepare(
      "UPDATE settings SET value = json_patch(value, ?), updated_at = ? WHERE key = 'chat_tool_modes'",
    )
    .bind(
      JSON.stringify({ read_plans: "context", read_quit_summary: "off" }),
      "2026-10-13T01:00:00Z",
    )
    .run();
  assert.deepEqual(await modes(), [
    ["read_plans", "on_demand"],
    ["read_quit_summary", "off"],
    ["create_plan", "off"],
    ["read_history", "on_demand"],
    ["propose_reschedule", "on_demand"],
    ...Object.keys(boardTools).map((name) => [name, "off"]),
    ["ls", "on_demand"],
    ["grep", "on_demand"],
    ["read", "on_demand"],
    ["generate_title", "off"],
    ["compact_context", "auto"],
    ["watchdog", "auto"],
    ["tool_summary", "auto"],
    ["skill", "on_demand"],
    ["run_skill", "on_demand"],
  ]);
  await send({ sessionId: session.id });
  assert.deepEqual(names(requests[1]), ["skill", "read_plans"]);
  assert.doesNotMatch(
    JSON.stringify(requests[1]),
    /准备项目说明|本轮无烟|read_quit_summary/,
  );
  assert.equal(requests[2].messages.at(-1).role, "tool");
  assert.match(requests[2].messages.at(-1).content, /准备项目说明/);
  assert.doesNotMatch(JSON.stringify(requests[2]), /本轮无烟：/);

  await set("read_plans", "off");
  await set("read_quit_summary", "on_demand");
  await send({ space: "mascot", includeContext: true });
  assert.deepEqual(names(requests[3]), [
    "skill",
    "read_quit_summary",
    "read_history",
  ]);
  assert.doesNotMatch(
    JSON.stringify(requests[3]),
    /准备项目说明|read_plans|本轮无烟：/,
  );
  assert.match(requests[4].messages.at(-1).content, /本轮无烟：/);
  assert.doesNotMatch(requests[4].messages.at(-1).content, /准备项目说明/);
  await send({ includeContext: false });
  assert.deepEqual(names(requests[5]), []);
  assert.doesNotMatch(JSON.stringify(requests[5]), /本轮无烟：|准备项目说明/);

  await send({ content: "纯文本" });
  assert.deepEqual(names(requests[6]), ["skill", "read_quit_summary"]);
  assert.deepEqual(names(requests[7]), []);
  assert.doesNotMatch(
    JSON.stringify(requests[7]),
    /本轮无烟：|准备项目说明|read_quit_summary|four-plans|skill/,
  );
  await set("read_quit_summary", "off");
  await send({ sessionId: session.id });
  assert.deepEqual(names(requests[8]), ["skill"]);
  const noRecords =
    /本轮无烟|准备项目说明|read_plans|read_quit_summary|查询个人记录|今日 \/ 三天任务/;
  assert.doesNotMatch(JSON.stringify(requests[8]), noRecords);
  await send({ space: "mascot", content: "你好" });
  assert.deepEqual(names(requests[9]), ["skill", "read_history"]);
  assert.doesNotMatch(JSON.stringify(requests[9]), noRecords);
  await set("read_plans", "on_demand");
  await send({ sessionId: session.id, content: "你好" });
  assert.deepEqual(names(requests[10]), ["skill", "read_plans"]);
  assert.doesNotMatch(
    JSON.stringify(requests[10]),
    /准备项目说明|read_quit_summary/,
  );
});

test("创建计划按需启用，普通聊天和多云共用看板写入，关闭后立即移除", async (t) => {
  const requests = [];
  const args = {
    title: "去银行办卡",
    date: "2026-10-14",
    bucket: "today",
    notes: "带身份证",
    importance: 4,
    reminderTime: "15:00",
    reminderAdvance: 10,
  };
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      if (
        names(body).includes("create_plan") &&
        body.messages.at(-1).role === "user"
      )
        return completion("", body, [
          { name: "create_plan", args },
          { name: "create_plan", args: { ...args, title: "重复创建" } },
        ]);
      return completion("处理完毕", body);
    },
  });
  await setup(f);
  const set = (mode) =>
    json(f, "PATCH", toolsPath, { name: "create_plan", mode });
  const send = (extra = {}) =>
    json(f, "POST", sendPath, {
      ...binding,
      content:
        "帮我添加明天去银行办卡的计划，带身份证，4 星，下午三点提前十分钟提醒我",
      ...extra,
    });
  await send();
  assert.ok(!names(requests.at(-1)).includes("create_plan"));
  await set("on_demand");
  await send({ includeContext: false });
  assert.ok(!names(requests.at(-1)).includes("create_plan"));
  await json(f, "PATCH", toolsPath, { name: "read_plans", mode: "off" });
  const { createdPlanId } = await send();
  const first = requests.at(-2);
  assert.ok(!names(first).includes("read_plans"));
  const tool = first.tools.find(
    (t) => t.function.name === "create_plan",
  ).function;
  assert.match(tool.description, /2026-10-13.*09:00/);
  assert.deepEqual(tool.parameters.properties.bucket.enum, [
    "today",
    "three",
    "week",
    "month",
  ]);
  assert.match(requests.at(-1).messages.at(-2).content, /去银行办卡/);
  assert.match(requests.at(-1).messages.at(-1).content, /本轮已经创建/);
  const { buckets, nextReminder } = await f.board();
  assert.equal(buckets.three.length, 1);
  const [saved] = buckets.three;
  assert.equal(saved.id, createdPlanId);
  for (const [key, value] of Object.entries(args))
    assert.equal(saved[key], value);
  assert.equal(saved.reminderDate, args.date);
  assert.equal(nextReminder.at, "2026-10-14T06:50:00.000Z");
  assert.equal((await f.board(args.date)).buckets.today[0].id, saved.id);

  Object.assign(args, {
    bucket: "week",
    date: "2026-10-13",
    title: "整理资料",
  });
  const mascot = await send({
    space: "mascot",
    content: "帮我创建一项周计划，整理资料",
  });
  assert.equal((await f.board()).buckets.week[0].id, mascot.createdPlanId);
  await set("off");
  await send({ space: "mascot" });
  assert.ok(!names(requests.at(-1)).includes("create_plan"));
  assert.equal((await f.board()).buckets.week.length, 1);
});

test("创建计划校验参数，模型失败和停止生成均不留下任务", async (t) => {
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const results = [];
  let args;
  let action;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      const last = body.messages.at(-1);
      if (last.role === "user")
        return completion("", body, [{ name: "create_plan", args }]);
      results.push(last.content);
      if (action === "stop") {
        started.resolve();
        await finish.promise;
      }
      if (action === "error")
        return Response.json({ error: { message: "未完成" } }, { status: 400 });
      return completion("收到", body);
    },
  });
  await setup(f);
  await json(f, "PATCH", toolsPath, { name: "create_plan", mode: "on_demand" });
  const plan = { title: "写周报", date: "2026-10-13", bucket: "today" };
  const send = (requestId) =>
    f.send("POST", sendPath, {
      ...binding,
      content: "添加写周报的计划",
      requestId,
    });
  for (const [patch, error] of [
    [{ date: "2026-02-30" }, /有效的日期/],
    [{ title: " " }, /计划标题/],
    [{ date: "2026-10-12" }, /早于今天/],
    [{ reminderTime: "09:10", reminderAdvance: 20 }, /时间已过/],
    [{ importance: 7 }, /importance/],
  ]) {
    args = { ...plan, ...patch };
    const response = await send();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).createdPlanId, undefined);
    assert.match(results.at(-1), error);
  }
  args = plan;
  action = "error";
  assert.ok(!(await send()).ok);
  assert.match(results.at(-1), /写周报/);
  action = "stop";
  const requestId = "f".repeat(32);
  const pending = send(requestId);
  try {
    await started.promise;
    assert.equal(
      (await f.send("DELETE", sendPath + "/" + requestId)).status,
      204,
    );
  } finally {
    finish.resolve();
  }
  assert.equal((await pending).status, 499);
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM tasks").first("n"),
    0,
  );
});

test("read_plans takes the first six tasks in board order when importance ties", async (t) => {
  let plans;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      const last = body.messages.at(-1);
      if (last.role === "user") return completion("", body, ["read_plans"]);
      plans = last.content;
      return completion("已查看", body);
    },
  });
  await setup(f);
  await f.create("today", "2026-10-14", "先安排的明日计划");
  await f.now("2026-10-13T01:01:00Z");
  await f.create("today", "2026-10-13", "今日重点");
  await f.create("week", "2026-10-07", "周计划今天截止");
  await f.create("month", "2026-09-15", "月计划明天截止");
  for (let i = 1; i <= 5; i++)
    await f.create("three", "2026-10-13", `三天计划${i}`);

  const { today, three } = (await f.board()).buckets;
  assert.equal(three[0].title, "先安排的明日计划");
  await json(f, "POST", sendPath, { ...binding, content: "查看计划" });
  assert.deepEqual(
    [...plans.matchAll(/"([^"]+)"/g)].map((match) => match[1]),
    [...today, ...three].slice(0, 6).map(({ title }) => title),
  );
});

test("changing tools, MCP or skills never changes the other sources or the role", async (t) => {
  const requests = [];
  let discovery = 0;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      if (new URL(request.url).hostname === "chat.local.test") {
        requests.push(body);
        return completion("已回复", body);
      }
      if (body.method === "notifications/initialized")
        return new Response(null, { status: 202 });
      if (body.method === "tools/list") discovery++;
      const result =
        body.method === "initialize"
          ? {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "fixture", version: "1" },
              capabilities: { tools: {} },
            }
          : {
              tools: ["lookup", "ignored"].map((name) => ({
                name,
                inputSchema: { type: "object" },
              })),
            };
      return Response.json({ jsonrpc: "2.0", id: body.id, result });
    },
  });
  await setup(f);
  const roleInput = {
    name: "独立角色",
    description: "不绑定技能",
    instructions: "优先给出结论",
  };
  const role = await json(f, "POST", "/api/chat/roles", roleInput, 201);
  const configure = (enabled) =>
    json(f, "PUT", "/api/settings/mcp", {
      mcpServers: {
        notes: {
          url: "https://notes.local.test/mcp",
          allowedTools: ["lookup"],
          enabled,
        },
      },
    });
  await configure(true);
  await json(f, "PATCH", toolsPath, { name: "read_quit_summary", mode: "off" });
  for (const name of ["weekly-review", "daily-review"])
    await json(
      f,
      "POST",
      skillsPath,
      { name, description: "复盘", instructions: "汇总进度" },
      201,
    );
  const changeSkill = (name, enabled) =>
    json(f, "PATCH", skillsPath, { name, enabled });
  const send = async (includeContext = true) => {
    await json(f, "POST", sendPath, {
      ...binding,
      persona: role.id,
      includeContext,
      content: "你好",
    });
    const body = requests.at(-1);
    assert.match(body.messages[0].content, /优先给出结论/);
    return { system: body.messages[0].content, tools: names(body).sort() };
  };
  await changeSkill("daily-review", false);
  const first = await send();
  assert.deepEqual(first.tools, ["mcp__notes__lookup", "read_plans", "skill"]);
  assert.match(first.system, /weekly-review/);
  assert.doesNotMatch(first.system, /daily-review/);
  await changeSkill("weekly-review", false);
  const second = await send();
  assert.deepEqual(second.tools, ["mcp__notes__lookup", "read_plans", "skill"]);
  assert.match(second.system, /"name":"four-plans"/);
  assert.doesNotMatch(second.system, /weekly-review|daily-review/);
  await configure(false);
  await changeSkill("daily-review", true);
  const third = await send(false);
  assert.deepEqual(third.tools, ["skill"]);
  assert.match(third.system, /daily-review/);
  assert.doesNotMatch(
    third.system,
    /MCP|weekly-review|four-plans|今日 \/ 三天任务/,
  );
  assert.equal(discovery, 2);
  assert.deepEqual(
    (await json(f, "GET", "/api/chat/roles")).roles.find(
      (r) => r.id === role.id,
    ),
    role,
  );
});

test("DSH lets the model answer after a duplicate warning and stops a batch that ignores it", async (t) => {
  const choices = [];
  let ignoreWarning = true;
  const errors = [];
  const f = await fixture(t, {
    handleStructuredLogs({ level, message }) {
      if (level === "error") errors.push(message);
    },
    outboundService: async (request) => {
      const body = await request.json();
      choices.push(body.tool_choice);
      const call =
        choices.length <= 3 || (ignoreWarning && choices.length === 4);
      return completion("结束", body, call ? ["read_plans"] : []);
    },
  });
  await setup(f);
  const turn = { ...binding, content: "查计划" };
  const error = await json(f, "POST", sendPath, turn, 400);
  assert.match(error.error, /重复.*工具/);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /reason\W+repeated_tool_call/);
  assert.match(errors[0], /模型仍在重复相同的工具请求/);
  assert.doesNotMatch(errors[0], /查计划|read_plans/);
  assert.deepEqual(choices, ["auto", "auto", "auto", "auto"]);
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM ai_chat_messages").first("n"),
    0,
  );
  choices.length = 0;
  ignoreWarning = false;
  const success = await json(f, "POST", sendPath, turn);
  assert.equal(success.assistantMessage.content, "结束");
  assert.equal(errors.length, 1);
  assert.deepEqual(choices, ["auto", "auto", "auto", "auto"]);
});

test("a tool preamble alone cannot complete a streamed or JSON send", async (t) => {
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      if (body.messages.at(-1).role === "tool") return completion("", body);
      const delta = {
        content: "我先查一下。",
        tool_calls: [
          {
            index: 0,
            id: "call_1",
            type: "function",
            function: { name: "read_plans", arguments: "{}" },
          },
        ],
      };
      const chunk = {
        id: "reply",
        model,
        choices: [{ index: 0, delta, finish_reason: "tool_calls" }],
      };
      return new Response(
        `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`,
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await setup(f);
  const body = { ...binding, content: "查计划" };
  const stream = await f.send("POST", sendPath, body, {
    Accept: "application/x-ndjson",
  });
  const events = (await stream.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(events[0].text, "我先查一下。");
  assert.equal(events.at(-1).type, "error");
  assert.equal(events.at(-1).code, "ai_empty");
  assert.equal((await json(f, "POST", sendPath, body, 400)).code, "ai_empty");
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM ai_chat_sessions").first("n"),
    0,
  );
});

test("exhausting the output budget before a tool call explains why the reply is empty", async (t) => {
  const f = await fixture(t, {
    outboundService: async () => {
      const chunk = {
        id: "reply",
        model,
        choices: [
          {
            index: 0,
            delta: { reasoning_content: "准备生成文档" },
            finish_reason: "length",
          },
        ],
      };
      return new Response(
        `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`,
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await setup(f);
  const error = await json(
    f,
    "POST",
    sendPath,
    { ...binding, content: "生成文档" },
    400,
  );
  assert.equal(error.code, "ai_empty");
  assert.match(error.error, /输出上限/);
});

test("a local skill setup failure prevents MCP discovery and model requests", async (t) => {
  const outgoing = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      outgoing.push(request.url);
      return new Response(null, { status: 503 });
    },
  });
  await setup(f);
  await json(f, "PUT", "/api/settings/mcp", {
    mcpServers: {
      notes: { url: "https://notes.local.test/mcp", allowedTools: ["lookup"] },
    },
  });
  await f.db
    .prepare("ALTER TABLE ai_chat_skills RENAME TO unavailable_test_skills")
    .run();
  await json(f, "POST", sendPath, { ...binding, content: "你好" }, 500);
  assert.deepEqual(outgoing, []);
});

test("a missing tool step report leaves a partial turn, distinct from the context estimate", async (t) => {
  let reportFinal = true;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      const final = body.messages.at(-1).role === "tool";
      return completion(
        "已回复",
        body,
        final ? [] : ["read_plans"],
        final === reportFinal
          ? { prompt_tokens: 100, completion_tokens: 10 }
          : undefined,
      );
    },
  });
  await setup(f);
  const send = async () =>
    (await json(f, "POST", sendPath, { ...binding, content: "查计划" }))
      .assistantMessage.usage;
  const completeContext = await send();
  assert.equal(completeContext.contextTokens, 110);
  assert.equal(completeContext.estimated, false);
  assert.equal(completeContext.turn.partial, true);
  assert.equal(completeContext.turn.totalTokens, 110);
  reportFinal = false;
  const estimated = await send();
  assert.equal(estimated.estimated, true);
  assert.ok(estimated.contextTokens > 110);
  assert.deepEqual(estimated.turn, completeContext.turn);
});

test("工具执行后上下文溢出，压缩历史并复用原工具结果", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      if (calls.length === 1) return completion("已保存", body);
      if (calls.length === 2) return completion("", body, ["read_plans"]);
      if (calls.length === 3)
        return Response.json(
          {
            error: {
              message: "prompt is too long: 2049 tokens > 2048 maximum",
            },
          },
          { status: 400 },
        );
      if (calls.length === 4) return completion("此前的约定", body);
      return completion("根据刚才的计划继续", body);
    },
  });
  await setup(f);
  const { session } = await json(f, "POST", sendPath, {
    ...binding,
    content: "旧消息".repeat(300),
  });
  const result = await json(f, "POST", sendPath, {
    sessionId: session.id,
    content: "查计划",
  });
  assert.equal(result.assistantMessage.content, "根据刚才的计划继续");
  assert.equal(calls.length, 5);
  assert.equal(calls[2].messages.at(-1).role, "tool");
  assert.match(
    calls[3].messages[0].content,
    /^You are a context summarization assistant/,
  );
  assert.match(calls[4].messages[0].content, /此前的约定/);
  assert.deepEqual(calls[4].messages.slice(1), calls[2].messages.slice(-3));
  assert.deepEqual(names(calls[4]), names(calls[2]));
  const { runs } = await json(
    f,
    "GET",
    "/api/chat/sessions/" + session.id + "/trajectory",
  );
  assert.equal(
    runs
      .find((r) => r.id === result.assistantMessage.id)
      .records.filter((r) => r.kind === "tool").length,
    1,
  );
});

test("工具目录携带服务端实际参数 schema，历史检索来源随设置变化", async (t) => {
  const f = await fixture(t);
  await setup(f);
  const byName = (tools, name) => tools.find((tool) => tool.name === name);
  const { tools } = await json(f, "GET", toolsPath);
  assert.deepEqual(byName(tools, "read_plans").parameters, {
    type: "object",
    properties: {},
    additionalProperties: false,
  });
  assert.deepEqual(byName(tools, "create_plan").parameters.required, [
    "title",
    "date",
    "bucket",
  ]);
  assert.deepEqual(byName(tools, "skill").parameters.required, ["name"]);
  assert.ok(byName(tools, "run_skill").parameters.properties.commands);
  assert.ok(byName(tools, "read_plan_board").parameters.properties.tagsOnly);
  assert.ok(byName(tools, "ls").parameters.properties);
  assert.equal(byName(tools, "compact_context").parameters, undefined);
  assert.equal(byName(tools, "generate_title").parameters, undefined);

  // 默认未授权个人日记；历史检索只声明当前可用的来源。
  const history = (list) =>
    byName(list, "read_history").parameters.properties.source.enum;
  assert.deepEqual(history(tools), ["memory", "plans"]);
  await json(f, "PUT", "/api/assistant/settings", {
    personalDiaryAccess: true,
  });
  assert.deepEqual(history((await json(f, "GET", toolsPath)).tools), [
    "memory",
    "plans",
    "diary",
  ]);
  await json(f, "PATCH", toolsPath, { name: "read_plans", mode: "off" });
  assert.deepEqual(history((await json(f, "GET", toolsPath)).tools), [
    "memory",
    "diary",
  ]);
});

test("工具函数定义可保存并在下一条消息生效，恢复默认后移除覆盖", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      const last = body.messages.at(-1);
      if (
        last.role === "user" &&
        last.content === "查看近期计划" &&
        names(body).includes("read_plans")
      )
        return completion("", body, [
          { name: "read_plans", args: { limit: 1 } },
        ]);
      return completion("已查看", body);
    },
  });
  await setup(f);
  const byName = (tools, name) => tools.find((tool) => tool.name === name);
  const before = byName((await json(f, "GET", toolsPath)).tools, "read_plans");
  assert.equal(before.customized, undefined);
  assert.equal(before.defaultParameters, undefined);
  const definition = {
    name: "read_plans",
    label: "自定义近期计划",
    description: "按自定义说明查看近期计划",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 3 },
      },
      required: ["limit"],
      additionalProperties: false,
    },
  };
  const saved = (await json(f, "PATCH", toolsPath, definition)).tools;
  const recent = byName(saved, "read_plans");
  assert.equal(recent.mode, "on_demand");
  assert.equal(recent.label, definition.label);
  assert.equal(recent.description, definition.description);
  assert.deepEqual(recent.parameters, definition.parameters);
  assert.equal(recent.customized, true);
  assert.equal(recent.defaultLabel, before.label);
  assert.equal(recent.defaultDescription, before.description);
  assert.deepEqual(recent.defaultParameters, before.parameters);
  assert.equal(byName(saved, "read_quit_summary").customized, undefined);

  const persisted = byName(
    (await json(f, "GET", toolsPath)).tools,
    "read_plans",
  );
  assert.equal(persisted.label, definition.label);
  assert.equal(persisted.description, definition.description);
  assert.deepEqual(persisted.parameters, definition.parameters);
  assert.equal(persisted.customized, true);
  const off = byName(
    (
      await json(f, "PATCH", toolsPath, {
        name: "read_plans",
        mode: "off",
      })
    ).tools,
    "read_plans",
  );
  assert.equal(off.mode, "off");
  assert.equal(off.label, definition.label);
  assert.equal(off.customized, true);
  assert.deepEqual(off.parameters, definition.parameters);
  await json(f, "PATCH", toolsPath, {
    name: "read_plans",
    mode: "on_demand",
  });

  await json(f, "POST", sendPath, { ...binding, content: "查看近期计划" });
  const declaration = requests[0].tools.find(
    (tool) => tool.function.name === "read_plans",
  ).function;
  assert.equal("label" in declaration, false);
  assert.equal(declaration.description, definition.description);
  assert.deepEqual(declaration.parameters, definition.parameters);
  assert.equal(requests[1].messages.at(-1).role, "tool");
  assert.match(requests[1].messages.at(-1).content, /今日 \/ 三天任务/);

  // 再次保存时只保留新的参数定义，覆盖原有的必填字段，名称和说明恢复默认。
  const parameters = {
    type: "object",
    properties: { query: { type: ["string", "null"], default: null } },
  };
  await json(f, "PATCH", toolsPath, {
    name: "read_plans",
    label: before.label,
    description: before.description,
    parameters,
  });
  const edited = byName((await json(f, "GET", toolsPath)).tools, "read_plans");
  assert.deepEqual(edited.parameters, parameters);
  assert.equal(edited.label, before.label);
  assert.equal(edited.description, before.description);
  await json(f, "POST", sendPath, { ...binding, content: "检查新定义" });
  const changed = requests
    .at(-1)
    .tools.find((tool) => tool.function.name === "read_plans").function;
  assert.deepEqual(changed.parameters, parameters);
  assert.equal(changed.description, before.description);

  const reset = byName(
    (
      await json(f, "PATCH", toolsPath, {
        name: "read_plans",
        label: before.label,
        description: before.description,
        parameters: before.parameters,
      })
    ).tools,
    "read_plans",
  );
  assert.equal(reset.customized, undefined);
  assert.equal(reset.label, before.label);
  assert.equal(reset.description, before.description);
  assert.deepEqual(reset.parameters, before.parameters);
  assert.equal(reset.defaultLabel, undefined);
  assert.equal(reset.defaultDescription, undefined);
  await json(f, "POST", sendPath, { ...binding, content: "再次查看" });
  const restored = requests
    .at(-1)
    .tools.find((tool) => tool.function.name === "read_plans").function;
  assert.equal(restored.description, before.description);
  assert.deepEqual(restored.parameters, before.parameters);
  const catalog = (await json(f, "GET", toolsPath)).tools;
  assert.equal(byName(catalog, "read_plans").customized, undefined);
  assert.deepEqual(byName(catalog, "read_plans").parameters, before.parameters);
});

test("只修改工具显示名称时不影响模型声明，恢复默认后移除覆盖", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      return completion("已回复", body);
    },
  });
  await setup(f);
  const before = (await json(f, "GET", toolsPath)).tools.find(
    (tool) => tool.name === "read_plans",
  );
  const saved = (
    await json(f, "PATCH", toolsPath, {
      name: "read_plans",
      label: "  最近计划  ",
      description: before.description,
      parameters: before.parameters,
    })
  ).tools.find((tool) => tool.name === "read_plans");
  assert.equal(saved.label, "最近计划");
  assert.equal(saved.description, before.description);
  assert.deepEqual(saved.parameters, before.parameters);
  assert.equal(saved.customized, true);
  assert.equal(saved.defaultLabel, before.label);
  assert.equal(saved.defaultDescription, before.description);
  assert.deepEqual(saved.defaultParameters, before.parameters);

  await json(f, "POST", sendPath, { ...binding, content: "你好" });
  const declaration = requests[0].tools.find(
    (tool) => tool.function.name === "read_plans",
  ).function;
  assert.equal(declaration.description, before.description);
  assert.deepEqual(declaration.parameters, before.parameters);
  assert.equal("label" in declaration, false);

  const reset = (
    await json(f, "PATCH", toolsPath, {
      name: "read_plans",
      label: before.label,
      description: before.description,
      parameters: before.parameters,
    })
  ).tools.find((tool) => tool.name === "read_plans");
  assert.equal(reset.label, before.label);
  assert.equal(reset.customized, undefined);
  assert.equal(reset.defaultLabel, undefined);
});

test("自定义函数定义同样替换固定工具和按需构造的工具声明", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      return completion("已回复", body);
    },
  });
  await setup(f);
  const before = (await json(f, "GET", toolsPath)).tools;
  const skill = {
    label: "自定义技能加载",
    description: "自定义技能加载说明",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
        path: { type: "string" },
      },
      required: ["name"],
      additionalProperties: false,
    },
  };
  const history = {
    label: "自定义历史查询",
    description: "自定义历史查询说明",
    parameters: {
      type: "object",
      properties: {
        source: { type: "string", enum: ["memory"] },
        keyword: { type: "string" },
      },
      required: ["source"],
      additionalProperties: false,
    },
  };
  await json(f, "PATCH", toolsPath, { name: "skill", ...skill });
  await json(f, "PATCH", toolsPath, {
    name: "read_history",
    ...history,
  });
  await json(f, "POST", sendPath, { ...binding, content: "你好" });
  const chat = requests.at(-1);
  const skillDeclaration = chat.tools.find(
    (tool) => tool.function.name === "skill",
  ).function;
  assert.equal("label" in skillDeclaration, false);
  assert.equal(skillDeclaration.description, skill.description);
  assert.deepEqual(skillDeclaration.parameters, skill.parameters);
  const recent = chat.tools.find(
    (tool) => tool.function.name === "read_plans",
  ).function;
  assert.equal(
    recent.description,
    before.find((tool) => tool.name === "read_plans").description,
  );

  await json(f, "POST", sendPath, {
    ...binding,
    space: "mascot",
    content: "你好",
  });
  const mascot = requests.at(-1);
  const historyDeclaration = mascot.tools.find(
    (tool) => tool.function.name === "read_history",
  ).function;
  assert.equal(historyDeclaration.description, history.description);
  assert.deepEqual(historyDeclaration.parameters, history.parameters);
});

test("只修改任一函数定义字段时保留另一字段的默认或运行时内容", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      return completion("已回复", body);
    },
  });
  await setup(f);
  const initial = (await json(f, "GET", toolsPath)).tools;
  const byName = (tools, name) => tools.find((tool) => tool.name === name);
  const createPlan = byName(initial, "create_plan");
  const parameters = {
    ...createPlan.parameters,
    properties: {
      ...createPlan.parameters.properties,
      priority: {
        type: "integer",
        minimum: 1,
        maximum: 5,
        description: "自定义优先级",
      },
    },
  };
  await json(f, "PATCH", toolsPath, {
    name: "create_plan",
    mode: "on_demand",
  });
  const savedPlan = byName(
    (
      await json(f, "PATCH", toolsPath, {
        name: "create_plan",
        label: createPlan.label,
        description: createPlan.description,
        parameters,
      })
    ).tools,
    "create_plan",
  );
  assert.equal(savedPlan.customized, true);
  assert.equal(savedPlan.description, createPlan.description);
  assert.deepEqual(savedPlan.parameters, parameters);
  assert.equal(savedPlan.defaultDescription, createPlan.description);
  assert.deepEqual(savedPlan.defaultParameters, createPlan.parameters);
  await json(f, "POST", sendPath, { ...binding, content: "帮我添加计划" });
  const planDeclaration = requests
    .at(-1)
    .tools.find((tool) => tool.function.name === "create_plan").function;
  // 未修改的说明仍使用运行时的日期和调用约束。
  assert.match(planDeclaration.description, /2026-10-13.*09:00/);
  assert.notEqual(planDeclaration.description, createPlan.description);
  assert.deepEqual(planDeclaration.parameters, parameters);

  const history = byName(initial, "read_history");
  const savedHistory = byName(
    (
      await json(f, "PATCH", toolsPath, {
        name: "read_history",
        label: history.label,
        description: "自定义历史说明",
        parameters: history.parameters,
      })
    ).tools,
    "read_history",
  );
  assert.equal(savedHistory.customized, true);
  assert.equal(savedHistory.description, "自定义历史说明");
  assert.deepEqual(savedHistory.parameters, history.parameters);
  await json(f, "PATCH", toolsPath, { name: "read_plans", mode: "off" });
  const listed = byName(
    (await json(f, "GET", toolsPath)).tools,
    "read_history",
  );
  assert.equal(listed.description, "自定义历史说明");
  // 未修改的参数继续跟随当前工具开关生成来源枚举。
  assert.deepEqual(listed.parameters.properties.source.enum, ["memory"]);
  await json(f, "POST", sendPath, {
    ...binding,
    space: "mascot",
    content: "你好",
  });
  const historyDeclaration = requests
    .at(-1)
    .tools.find((tool) => tool.function.name === "read_history").function;
  assert.equal(historyDeclaration.description, "自定义历史说明");
  assert.deepEqual(historyDeclaration.parameters.properties.source.enum, [
    "memory",
  ]);
});

test("工具函数定义校验字段、大小和允许修改的范围", async (t) => {
  const f = await fixture(t);
  await setup(f);
  const valid = { type: "object", properties: {} };
  const body = (patch = {}) => ({
    name: "read_plans",
    label: "查看近期计划",
    description: "说明",
    parameters: valid,
    ...patch,
  });
  const reject = (body) => json(f, "PATCH", toolsPath, body, 400);
  await reject(body({ label: undefined }));
  await reject(body({ description: undefined }));
  await reject(body({ parameters: undefined }));
  await reject(body({ label: " " }));
  await reject(body({ label: "x".repeat(41) }));
  await reject(body({ parameters: { type: "array" } }));
  await reject(
    body({
      parameters: { type: "object", properties: { a: { type: "bogus" } } },
    }),
  );
  await reject(
    body({
      parameters: {
        type: "object",
        properties: { a: { type: "string" } },
        required: ["b"],
      },
    }),
  );
  await reject(
    body({
      parameters: {
        type: "object",
        properties: { a: { $ref: "#/definitions/a" } },
      },
    }),
  );
  await reject(
    body({
      parameters: {
        type: "object",
        properties: {},
        patternProperties: { "[": { type: "string" } },
      },
    }),
  );
  await reject(
    body({
      parameters: {
        type: "object",
        properties: { a: { type: "string" } },
        dependentRequired: { a: 5 },
      },
    }),
  );
  await reject(
    body({ parameters: { type: "object", properties: {}, allOf: 5 } }),
  );
  await reject(body({ description: " " }));
  await reject(body({ description: "x".repeat(4001) }));
  await reject(
    body({
      parameters: {
        type: "object",
        properties: {
          a: { type: "string", description: "x".repeat(16001) },
        },
      },
    }),
  );
  await reject(body({ mode: "on_demand" }));
  await reject(body({ name: "compact_context", label: "上下文自动压缩" }));
  await reject(body({ name: "missing", label: "不存在" }));
  await reject(body({ mode: "off" }));
  await reject(
    body({
      label: "改为别的名字",
      mode: "off",
      description: undefined,
      parameters: undefined,
    }),
  );
  const unchanged = (await json(f, "GET", toolsPath)).tools.find(
    (tool) => tool.name === "read_plans",
  );
  assert.equal(unchanged.customized, undefined);
  const saved = (
    await json(f, "PATCH", toolsPath, {
      name: "read_plans",
      label: "查看近期计划",
      description: "  最小定义  ",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    })
  ).tools.find((tool) => tool.name === "read_plans");
  assert.equal(saved.description, "最小定义");
  assert.deepEqual(saved.parameters, {
    type: "object",
    properties: {},
    additionalProperties: false,
  });
});
