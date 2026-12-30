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
  await set("load_skill", "off", 400);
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
    ["load_skill", "on_demand"],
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
  assert.deepEqual(namesInGroup("fixed"), ["load_skill", "run_skill"]);
  assert.deepEqual(
    tools.filter((tool) => tool.fixed).map(({ name, label }) => [name, label]),
    [
      ["load_skill", "读取技能说明"],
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
    "load_skill",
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
    ["load_skill", "on_demand"],
    ["run_skill", "on_demand"],
  ]);
  await send({ sessionId: session.id });
  assert.deepEqual(names(requests[1]), ["load_skill", "read_plans"]);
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
    "load_skill",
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
  assert.deepEqual(names(requests[6]), ["load_skill", "read_quit_summary"]);
  assert.deepEqual(names(requests[7]), []);
  assert.doesNotMatch(
    JSON.stringify(requests[7]),
    /本轮无烟：|准备项目说明|read_quit_summary|four-plans|load_skill/,
  );
  await set("read_quit_summary", "off");
  await send({ sessionId: session.id });
  assert.deepEqual(names(requests[8]), ["load_skill"]);
  const noRecords =
    /本轮无烟|准备项目说明|read_plans|read_quit_summary|查询个人记录|今日 \/ 三天任务/;
  assert.doesNotMatch(JSON.stringify(requests[8]), noRecords);
  await send({ space: "mascot", content: "你好" });
  assert.deepEqual(names(requests[9]), ["load_skill", "read_history"]);
  assert.doesNotMatch(JSON.stringify(requests[9]), noRecords);
  await set("read_plans", "on_demand");
  await send({ sessionId: session.id, content: "你好" });
  assert.deepEqual(names(requests[10]), ["load_skill", "read_plans"]);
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
  assert.deepEqual(first.tools, [
    "load_skill",
    "mcp__notes__lookup",
    "read_plans",
  ]);
  assert.match(first.system, /weekly-review/);
  assert.doesNotMatch(first.system, /daily-review/);
  await changeSkill("weekly-review", false);
  const second = await send();
  assert.deepEqual(second.tools, [
    "load_skill",
    "mcp__notes__lookup",
    "read_plans",
  ]);
  assert.match(second.system, /"name":"four-plans"/);
  assert.doesNotMatch(second.system, /weekly-review|daily-review/);
  await configure(false);
  await changeSkill("daily-review", true);
  const third = await send(false);
  assert.deepEqual(third.tools, ["load_skill"]);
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
  assert.deepEqual(byName(tools, "load_skill").parameters.required, ["name"]);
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
  assert.deepEqual(
    history((await json(f, "GET", toolsPath)).tools),
    ["memory", "plans", "diary"],
  );
  await json(f, "PATCH", toolsPath, { name: "read_plans", mode: "off" });
  assert.deepEqual(
    history((await json(f, "GET", toolsPath)).tools),
    ["memory", "diary"],
  );
});
