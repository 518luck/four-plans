import assert from "node:assert/strict";
import { test } from "vitest";
import { completion } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

const path = "/api/assistant/perception";

async function json(f, method, url, body, status = 200) {
  const response = await f.send(method, url, body);
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

test("感知范围需要登录，页面独立保存，清空页面和清空全局分别生效", async (t) => {
  const f = await fixture(t);
  const save = (scope, items, status) =>
    json(f, "PUT", path, { scope, items }, status);
  await json(f, "GET", path, undefined, 401);
  await save("global", [], 401);
  await f.setup();
  const defaults = ["builtin:four-plans", "context:runtime"];
  assert.deepEqual((await json(f, "GET", path)).scopes.global, defaults);
  const board = ["tool:read_plans"];
  const chat = ["extension:compact_context"];
  await save("board", board);
  const saved = await save("chat", chat);
  assert.deepEqual(saved.scopes.board, board);
  assert.deepEqual(saved.scopes.chat, chat);
  assert.deepEqual(saved.scopes.global, defaults);
  await save("unknown-page", [], 400);
  assert.deepEqual(await json(f, "GET", path), saved);

  const reset = await save("board", []);
  assert.deepEqual(reset.scopes.board ?? [], []);
  assert.deepEqual(reset.scopes.global, defaults);
  await save("global", []);
  const { scopes } = await json(f, "GET", path);
  assert.deepEqual(scopes.global, []);
  assert.deepEqual(scopes.board ?? [], []);
  assert.deepEqual(scopes.chat, chat);
});

test("内置技能更名保留全局和页面关联，不改动用户技能或相似名称", async (t) => {
  const f = await fixture(t, {}, 70);
  await f.setup();
  const old = "builtin:four-plans-doc";
  const other = ["skill:four-plans-doc", "builtin:four-plans-doc-extra"];
  await json(f, "PUT", path, { scope: "global", items: [old, ...other] });
  await json(f, "PUT", path, { scope: "board", items: ["tool:read_plans", old] });
  await f.migrateTo();
  const global = ["builtin:four-plans", ...other];
  assert.deepEqual((await json(f, "GET", path)).scopes, {
    global,
    board: ["tool:read_plans", "builtin:four-plans"],
  });
  await json(f, "PUT", path, { scope: "board", items: [] });
  assert.deepEqual((await json(f, "GET", path)).scopes, { global });
});

test("看板未关联的技能仍可读取，感知范围不改变工具、助手设置或页面时间", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      const load = { name: "skill", args: { name: "meeting" } };
      return completion("已整理", body, calls.length === 1 ? [load] : []);
    },
  });
  await f.setup();
  const model = "fixture-model";
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: "fixture",
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: model,
  });
  const skill = await json(
    f,
    "POST",
    "/api/chat/skills",
    { name: "meeting", description: "整理会议", instructions: "提取会议决定。" },
    201,
  );
  const settings = await json(f, "GET", "/api/assistant/settings");
  const tools = await json(f, "GET", "/api/chat/tools");
  await json(f, "PUT", path, { scope: "global", items: [] });
  await json(f, "PUT", path, { scope: "board", items: ["tool:read_plans"] });
  await json(f, "PUT", path, { scope: "chat", items: ["skill:meeting"] });
  assert.deepEqual(await json(f, "GET", "/api/chat/skills"), {
    skills: [skill],
  });
  assert.deepEqual(await json(f, "GET", "/api/assistant/settings"), settings);
  assert.deepEqual(await json(f, "GET", "/api/chat/tools"), tools);

  await json(f, "POST", "/api/chat/send", {
    providerId: "fixture",
    model,
    space: "mascot",
    page: "board",
    content: "帮我整理会议决定",
  });
  const system = calls[0].messages[0].content;
  assert.match(system, /提问页面：计划总览/);
  assert.match(system, /北京时间：2026-10-13 09:00/);
  assert.match(system, /"name":"four-plans"/);
  assert.match(system, /meeting/);
  const names = calls[0].tools.map((tool) => tool.function.name);
  assert.ok(names.includes("read_quit_summary"));
  assert.ok(names.includes("skill"));
  assert.match(calls[1].messages.at(-1).content, /<skill_content name="meeting">/);
  assert.ok(calls[1].messages.at(-1).content.includes("提取会议决定。"));
});
