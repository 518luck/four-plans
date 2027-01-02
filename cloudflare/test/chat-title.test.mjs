import assert from "node:assert/strict";
import { test } from "vitest";
import { completion } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

const runs = "/api/chat/runs";
const sessions = "/api/chat/sessions";
const a = "a".repeat(32),
  b = "b".repeat(32),
  c = "c".repeat(32);
const start = (id, sessionId, content = "问题" + id[0]) => ({
  requestId: id,
  sessionId,
  space: "chat",
  providerId: "fixture",
  model: "fixture-model",
  content,
  includeContext: false,
});

function isTitle(body) {
  return String(body.messages?.[0]?.content ?? "").startsWith(
    "Create a concise title",
  );
}

function userText(body) {
  const content = body.messages?.[1]?.content;
  return Array.isArray(content)
    ? content.map((block) => block.text ?? "").join("")
    : String(content ?? "");
}

async function waitRun(f, id) {
  const until = Date.now() + 10000;
  while (true) {
    const response = await f.send("GET", runs + "/" + id);
    assert.equal(response.status, 200, await response.clone().text());
    const job = await response.json();
    if (!job.settling && job.state !== "running") return job;
    assert.ok(Date.now() < until, "等待后台生成完成超时");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function setup(t, respond) {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push({ host: new URL(request.url).hostname, body });
      return respond(body, calls);
    },
  });
  async function json(method, path, body, status = 200) {
    const response = await f.send(method, path, body);
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  await f.setup();
  await json("PUT", "/api/settings/llm-providers", {
    id: "fixture",
    name: "测试",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: "fixture-model",
    models: [{ id: "fixture-model", contextWindow: 65536 }],
  });
  await json("PUT", "/api/settings/llm-providers", {
    id: "titles",
    name: "标题模型",
    protocol: "openai",
    apiKey: "titles-key",
    baseUrl: "https://titles.local.test",
    defaultModel: "small",
    models: [{ id: "small", contextWindow: 65536 }],
  });
  return { f, calls, json };
}

test("官方全消息标题生成并同步到 D1，后续用户消息可修订标题", async (t) => {
  const titles = ["苏州园林周末游", "苏州园林两日游"];
  const { f, calls, json } = await setup(t, (body, all) => {
    if (isTitle(body)) {
      const count = all.filter((call) => isTitle(call.body)).length;
      return completion(titles[count - 1], body);
    }
    return completion("先去拙政园。", body);
  });

  const content = "您好！请帮我规划一个周末的苏州园林游览路线。";
  await json("POST", runs, start(a, undefined, content));
  await waitRun(f, a);
  let titleCalls = calls.filter((call) => isTitle(call.body));
  assert.equal(titleCalls.length, 1);
  assert.equal(titleCalls[0].host, "chat.local.test");
  assert.equal(titleCalls[0].body.model, "fixture-model");
  assert.equal(titleCalls[0].body.tools, undefined);
  assert.match(userText(titleCalls[0].body), /苏州园林/);
  assert.doesNotMatch(userText(titleCalls[0].body), /先去拙政园/);
  const sessionId = await f.db
    .prepare("SELECT id FROM ai_chat_sessions LIMIT 1")
    .first("id");
  const first = await json("GET", sessions + "/" + sessionId);
  assert.equal(first.session.title, "苏州园林周末游");

  await json("POST", runs, start(b, sessionId, "第二天去拙政园"));
  await waitRun(f, b);
  titleCalls = calls.filter((call) => isTitle(call.body));
  assert.equal(titleCalls.length, 2);
  const second = userText(titleCalls[1].body);
  assert.match(second, /currentTitle/);
  assert.match(second, /苏州园林周末游/);
  assert.match(second, /第二天去拙政园/);
  assert.equal(
    (await json("GET", sessions + "/" + sessionId)).session.title,
    "苏州园林两日游",
  );
});

test("标题使用单独设置的标题模型，失败保留原标题，关闭插件后不再调用模型", async (t) => {
  let failTitle = false;
  const { f, calls, json } = await setup(t, (body) => {
    if (isTitle(body)) {
      if (failTitle)
        return Response.json(
          { error: { message: "title unavailable" } },
          { status: 503 },
        );
      return completion("独立标题", body);
    }
    return completion("回复", body);
  });
  await json("PUT", "/api/assistant/default-models", {
    providerId: "titles",
    model: "small",
    targets: ["title"],
  });
  await json("POST", runs, start(a, undefined, "第一天的问题"));
  await waitRun(f, a);
  let titleCalls = calls.filter((call) => isTitle(call.body));
  assert.ok(titleCalls.length >= 1);
  assert.equal(titleCalls[0].host, "titles.local.test");
  assert.equal(titleCalls[0].body.model, "small");
  const sessionId = await f.db
    .prepare("SELECT id FROM ai_chat_sessions LIMIT 1")
    .first("id");
  assert.equal(
    (await json("GET", sessions + "/" + sessionId)).session.title,
    "独立标题",
  );

  failTitle = true;
  const before = titleCalls.length;
  await json("POST", runs, start(b, sessionId, "第二天的问题"));
  await waitRun(f, b);
  assert.ok(calls.filter((call) => isTitle(call.body)).length > before);
  const kept = await json("GET", sessions + "/" + sessionId);
  assert.equal(kept.session.title, "独立标题");
  assert.equal(kept.messages.at(-1).content, "回复");

  await json("PATCH", "/api/chat/runtime-plugins", {
    name: "SessionTitleService",
    enabled: false,
  });
  const count = calls.filter((call) => isTitle(call.body)).length;
  const content = "关闭标题后开始的新聊天，不应该再调用标题模型";
  await json("POST", runs, start(c, undefined, content));
  await waitRun(f, c);
  assert.equal(calls.filter((call) => isTitle(call.body)).length, count);
  const created = await f.db
    .prepare("SELECT id,title FROM ai_chat_sessions ORDER BY updated_at DESC, rowid DESC LIMIT 1")
    .first();
  assert.equal(created.title, [...content].slice(0, 24).join(""));
});

test("手动改名钉住官方标题，后续消息不再自动修改", async (t) => {
  const { f, calls, json } = await setup(t, (body) => {
    if (isTitle(body)) return completion("初始标题", body);
    return completion("回复", body);
  });
  await json("POST", runs, start(a, undefined, "第一轮问题"));
  await waitRun(f, a);
  const titleCalls = () => calls.filter((call) => isTitle(call.body)).length;
  assert.equal(titleCalls(), 1);
  const sessionId = await f.db
    .prepare("SELECT id FROM ai_chat_sessions LIMIT 1")
    .first("id");
  assert.equal(
    (await json("GET", sessions + "/" + sessionId)).session.title,
    "初始标题",
  );
  const renamed = await json("PATCH", sessions + "/" + sessionId, {
    title: "我的标题",
  });
  assert.equal(renamed.title, "我的标题");
  await json("POST", runs, start(b, sessionId, "第二轮问题"));
  await waitRun(f, b);
  assert.equal(titleCalls(), 1);
  assert.equal(
    (await json("GET", sessions + "/" + sessionId)).session.title,
    "我的标题",
  );
});
