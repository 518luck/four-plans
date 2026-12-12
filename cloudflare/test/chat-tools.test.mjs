import assert from "node:assert/strict";
import { test } from "node:test";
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

function stream(tool) {
  const delta = tool
    ? {
        tool_calls: [
          {
            index: 0,
            id: "query",
            type: "function",
            function: { name: tool, arguments: "{}" },
          },
        ],
      }
    : { content: "已回复" };
  const chunk = {
    id: "reply",
    model,
    choices: [{ index: 0, delta, finish_reason: tool ? "tool_calls" : "stop" }],
  };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
    headers: { "Content-Type": "text/event-stream" },
  });
}

async function setup(f) {
  await f.setup();
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: model,
  });
}

test("built-in tools independently attach, load on demand or stay off, subject to the conversation switch", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      if (!body.tools?.length)
        return Response.json({ choices: [{ message: { content: "已回复" } }] });
      if (body.messages.at(-1).content === "纯文本")
        return Response.json(
          { error: { message: "Tool calling is not supported" } },
          { status: 400 },
        );
      return stream(
        body.messages.at(-1).role === "user" ? names(body)[0] : undefined,
      );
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
    ["read_plans", "context"],
    ["read_quit_summary", "context"],
  ]);
  await f.create("today", "2026-10-13", "准备项目说明");
  await json(f, "PUT", "/api/quit/profile", {
    startedAt: "2026-10-10T00:00:00Z",
    cigarettesPerDay: 20,
    cigarettesPerPack: 20,
    pricePerPack: 24,
  });
  const { session } = await send();
  assert.match(requests[0].messages[0].content, /准备项目说明/);
  assert.match(requests[0].messages[0].content, /本轮无烟：/);
  assert.deepEqual(names(requests[0]), []);
  await set("read_quit_summary", "off");
  await set("read_plans", "on_demand");
  assert.deepEqual(await modes(), [
    ["read_plans", "on_demand"],
    ["read_quit_summary", "off"],
  ]);
  await send({ sessionId: session.id });
  assert.deepEqual(names(requests[1]), ["read_plans"]);
  assert.doesNotMatch(JSON.stringify(requests[1]), /准备项目说明|本轮无烟：/);
  assert.equal(requests[2].messages.at(-1).role, "tool");
  assert.match(requests[2].messages.at(-1).content, /准备项目说明/);
  assert.doesNotMatch(JSON.stringify(requests[2]), /本轮无烟：/);

  await set("read_plans", "context");
  await set("read_quit_summary", "on_demand");
  await send({ space: "mascot", includeContext: true });
  assert.deepEqual(names(requests[3]), ["read_quit_summary"]);
  assert.match(requests[3].messages[0].content, /准备项目说明/);
  assert.doesNotMatch(JSON.stringify(requests[3]), /本轮无烟：/);
  assert.match(requests[4].messages.at(-1).content, /本轮无烟：/);
  assert.doesNotMatch(requests[4].messages.at(-1).content, /准备项目说明/);
  await send({ includeContext: false });
  assert.deepEqual(names(requests[5]), []);
  assert.doesNotMatch(JSON.stringify(requests[5]), /本轮无烟：|准备项目说明/);

  await set("read_plans", "off");
  await send({ content: "纯文本" });
  assert.deepEqual(names(requests[6]), ["read_quit_summary"]);
  assert.deepEqual(names(requests[7]), []);
  assert.doesNotMatch(
    JSON.stringify(requests[7]),
    /本轮无烟：|准备项目说明|read_quit_summary/,
  );
  await set("read_quit_summary", "off");
  await send();
  assert.deepEqual(names(requests[8]), []);
  assert.doesNotMatch(JSON.stringify(requests[8]), /本轮无烟：|准备项目说明/);
});

test("changing tools, MCP or skills never changes the other sources or the role", async (t) => {
  const requests = [];
  let discovery = 0;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      if (new URL(request.url).hostname === "chat.local.test") {
        requests.push(body);
        return stream();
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
  await json(f, "PATCH", toolsPath, { name: "read_plans", mode: "on_demand" });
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
