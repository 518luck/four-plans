import assert from "node:assert/strict";
import { test } from "node:test";
import { completion, disableChatTitles } from "./chat-fixture.mjs";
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
          ? names(body).slice(0, 1)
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
    ["read_history", "on_demand"],
    ["propose_reschedule", "on_demand"],
    ["ls", "on_demand"],
    ["grep", "on_demand"],
    ["read", "on_demand"],
    ["generate_title", "off"],
    ["compact_context", "auto"],
    ["watchdog", "auto"],
    ["care_plan", "auto"],
    ["care_busy", "off"],
    ["care_streak", "off"],
    ["care_sleep", "auto"],
    ["care_stress", "auto"],
    ["care_tired", "auto"],
    ["care_mood", "auto"],
    ["care_delay", "auto"],
  ]);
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
  assert.deepEqual(names(requests[0]), ["read_plans", "read_quit_summary"]);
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
    ["read_history", "on_demand"],
    ["propose_reschedule", "on_demand"],
    ["ls", "on_demand"],
    ["grep", "on_demand"],
    ["read", "on_demand"],
    ["generate_title", "off"],
    ["compact_context", "auto"],
    ["watchdog", "auto"],
    ["care_plan", "auto"],
    ["care_busy", "off"],
    ["care_streak", "off"],
    ["care_sleep", "auto"],
    ["care_stress", "auto"],
    ["care_tired", "auto"],
    ["care_mood", "auto"],
    ["care_delay", "auto"],
  ]);
  await send({ sessionId: session.id });
  assert.deepEqual(names(requests[1]), ["read_plans"]);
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
  assert.deepEqual(names(requests[3]), ["read_quit_summary", "read_history"]);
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
  assert.deepEqual(names(requests[6]), ["read_quit_summary"]);
  assert.deepEqual(names(requests[7]), []);
  assert.doesNotMatch(
    JSON.stringify(requests[7]),
    /本轮无烟：|准备项目说明|read_quit_summary/,
  );
  await set("read_quit_summary", "off");
  await send({ sessionId: session.id });
  assert.deepEqual(names(requests[8]), []);
  const noRecords =
    /本轮无烟|准备项目说明|read_plans|read_quit_summary|查询个人记录|今日 \/ 三天任务/;
  assert.doesNotMatch(JSON.stringify(requests[8]), noRecords);
  await send({ space: "mascot", content: "你好" });
  assert.deepEqual(names(requests[9]), ["read_history"]);
  assert.doesNotMatch(JSON.stringify(requests[9]), noRecords);
  await set("read_plans", "on_demand");
  await send({ sessionId: session.id, content: "你好" });
  assert.deepEqual(names(requests[10]), ["read_plans"]);
  assert.doesNotMatch(
    JSON.stringify(requests[10]),
    /准备项目说明|read_quit_summary/,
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
  assert.deepEqual(second.tools, ["mcp__notes__lookup", "read_plans"]);
  assert.doesNotMatch(second.system, /load_skill|weekly-review|daily-review/);
  await configure(false);
  await changeSkill("daily-review", true);
  const third = await send(false);
  assert.deepEqual(third.tools, ["load_skill"]);
  assert.match(third.system, /daily-review/);
  assert.doesNotMatch(third.system, /MCP|weekly-review|今日 \/ 三天任务/);
  assert.equal(discovery, 2);
  assert.deepEqual(
    (await json(f, "GET", "/api/chat/roles")).roles.find(
      (r) => r.id === role.id,
    ),
    role,
  );
});

test("tool allowance permits a final answer but stops repeated calls even if the provider ignores none", async (t) => {
  const choices = [];
  let ignoreLimit = true;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      choices.push(body.tool_choice);
      const call = choices.length <= 3 || (ignoreLimit && choices.length <= 5);
      return completion("结束", body, call ? ["read_plans"] : []);
    },
  });
  await setup(f);
  const turn = { ...binding, content: "查计划" };
  const error = await json(f, "POST", sendPath, turn, 400);
  assert.match(error.error, /工具.*上限/);
  assert.deepEqual(choices, ["auto", "auto", "auto", "none"]);
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM ai_chat_messages").first("n"),
    0,
  );
  choices.length = 0;
  ignoreLimit = false;
  const success = await json(f, "POST", sendPath, turn);
  assert.equal(success.assistantMessage.content, "结束");
  assert.deepEqual(choices, ["auto", "auto", "auto", "none"]);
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
        return Response.json({ error: { message: "prompt is too long: 2049 tokens > 2048 maximum" } }, { status: 400 });
      if (calls.length === 4) return completion("此前的约定", body);
      return completion("根据刚才的计划继续", body);
    },
  });
  await setup(f);
  const { session } = await json(f, "POST", sendPath, {
    ...binding, content: "旧消息".repeat(300),
  });
  const result = await json(f, "POST", sendPath, { sessionId: session.id, content: "查计划" });
  assert.equal(result.assistantMessage.content, "根据刚才的计划继续");
  assert.equal(calls.length, 5);
  assert.equal(calls[2].messages.at(-1).role, "tool");
  assert.match(calls[3].messages[0].content, /^压缩当前聊天的历史/);
  assert.match(calls[4].messages[0].content, /此前的约定/);
  assert.deepEqual(calls[4].messages.slice(1), calls[2].messages.slice(-3));
  assert.deepEqual(names(calls[4]), names(calls[2]));
  const { runs } = await json(f, "GET", "/api/chat/sessions/" + session.id + "/trajectory");
  assert.equal(runs.find(r => r.id === result.assistantMessage.id).records.filter(r => r.kind === "tool").length, 1);
});
