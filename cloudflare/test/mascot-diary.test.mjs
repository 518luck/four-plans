import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { messageTokens } from "../src/agent/context.ts";
import { completion, disableChatTitles } from "./chat-fixture.mjs";
import { applyMigration, fixture } from "./fixture.mjs";

const diary = "/api/assistant/diary";
const send = "/api/chat/send";
const model = { providerId: "test", model: "test-model" };

test("diary groups completed plans and saved mascot conversations by Shanghai date, and keeps user edits", async (t) => {
  const f = await fixture(t, {
    outboundService: async (request) =>
      completion("可以。", await request.json()),
  });
  assert.equal((await f.send("GET", diary)).status, 401);
  await f.setup();
  const json = async (method, path, data, status = 200) => {
    const response = await f.send(method, path, data);
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  };
  await json("PUT", "/api/settings/llm-providers", {
    id: model.providerId,
    name: "测试模型",
    protocol: "openai",
    baseUrl: "https://chat.test/v1",
    defaultModel: model.model,
    apiKey: "fixture",
  });
  const task = await f.create("today", "2026-10-13", "整理周报");
  await json("PATCH", "/api/tasks/" + task.id, {
    version: task.version,
    done: true,
  });
  await json("POST", send, { ...model, content: "普通聊天" });
  await json("POST", send, {
    ...model,
    space: "mascot",
    content: "讨论周报结构",
  });
  await json("POST", send, { ...model, space: "mascot", content: "再补一段" });
  const record = await json("GET", diary);
  assert.deepEqual(record.activities, [
    "聊了「讨论周报结构」",
    "完成了「整理周报」",
  ]);
  assert.deepEqual(record.note, {
    version: 0,
    content: "- 聊了「讨论周报结构」\n- 完成了「整理周报」",
  });

  const edited = { version: 0, content: "今天把周报整理好了。" };
  assert.deepEqual(await json("PUT", diary, edited), {
    version: 1,
    content: edited.content,
  });
  assert.equal((await json("PUT", diary, edited, 409)).code, "note_changed");
  const second = await f.create("today", "2026-10-13", "发送周报");
  await json("PATCH", "/api/tasks/" + second.id, {
    version: second.version,
    done: true,
  });
  const updated = await json("GET", diary);
  assert.equal(updated.note.content, edited.content);
  assert.ok(updated.activities.includes("完成了「发送周报」"));

  await f.now("2026-10-13T16:00:00.000Z");
  await json("POST", send, { ...model, space: "mascot", content: "新的一天" });
  assert.deepEqual((await json("GET", diary)).activities, [
    "聊了「新的一天」",
  ]);
  const month = diary + "?month=2026-10";
  await json("PUT", diary + "?date=2026-09-30", {
    version: 0,
    content: "上月便签",
  });
  const longEntry = "记".repeat(500);
  await json("PUT", diary + "?date=2026-10-01", {
    version: 0,
    content: longEntry,
  });
  assert.deepEqual(await json("GET", month), [
    { date: "2026-10-14", preview: "- 聊了「新的一天」" },
    { date: "2026-10-13", preview: edited.content },
    { date: "2026-10-01", preview: longEntry.slice(0, 360) },
  ]);
  assert.deepEqual(await json("GET", diary + "?month=2026-09"), [
    { date: "2026-09-30", preview: "上月便签" },
  ]);
  assert.deepEqual(await json("GET", diary + "?month=2026-08"), []);
  await json("PUT", diary + "?date=2026-10-14", { version: 0, content: "" });
  assert.equal((await json("GET", month)).length, 2);
  await json("GET", diary + "?month=2026-13", undefined, 400);
  await json("GET", diary + "?month=2026-11", undefined, 400);
  assert.equal(
    (await json("GET", diary + "?date=2026-10-13")).note.content,
    edited.content,
  );
  await json("GET", diary + "?date=2026-02-30", undefined, 400);
  await json("GET", diary + "?date=2026-10-15", undefined, 400);
});

test("saved diaries from different dates become mascot memory, and edits and clearing are reflected", async (t) => {
  const prompts = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      prompts.push(body.messages[0].content);
      return completion("好。", body);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const json = async (method, path, data) => {
    const response = await f.send(method, path, data);
    assert.ok(response.ok, await response.clone().text());
    return response.json();
  };
  await json("PUT", "/api/settings/llm-providers", {
    id: model.providerId,
    name: "测试模型",
    protocol: "openai",
    baseUrl: "https://chat.test/v1",
    defaultModel: model.model,
    apiKey: "fixture",
  });
  const olderDiary = diary + "?date=2025-09-01";
  await json("PUT", olderDiary, {
    content: "我喜欢用纸笔写提纲。",
    version: 0,
  });
  await json("PUT", diary, { content: "我上午最专注。", version: 0 });
  await json("POST", "/api/diary", {
    date: "2026-10-13",
    content: "自己的日记正文",
    requestId: "a".repeat(32),
  });
  const { session } = await json("POST", send, {
    ...model,
    content: "你好",
    includeContext: false,
    space: "mascot",
  });
  assert.match(prompts.at(-1), /我上午最专注/);
  assert.match(prompts.at(-1), /2025-09-01.*我喜欢用纸笔写提纲/);
  assert.doesNotMatch(prompts.at(-1), /自己的日记正文/);
  await json("POST", send, {
    ...model,
    content: "普通聊天",
    includeContext: false,
  });
  assert.doesNotMatch(prompts.at(-1), /我上午最专注/);
  assert.doesNotMatch(prompts.at(-1), /我喜欢用纸笔写提纲/);
  assert.doesNotMatch(prompts.at(-1), /自己的日记正文/);
  await json("PUT", diary, { content: "我晚上最专注。", version: 1 });
  await json("POST", send, { sessionId: session.id, content: "继续聊" });
  assert.match(prompts.at(-1), /我晚上最专注/);
  assert.doesNotMatch(prompts.at(-1), /我上午最专注/);
  await json("PUT", diary, { content: "", version: 2 });
  await json("PUT", olderDiary, { content: "", version: 1 });
  await json("POST", send, { sessionId: session.id, content: "继续聊" });
  assert.doesNotMatch(prompts.at(-1), /长期记忆/);
});

test("old memory becomes a dated diary without overwriting today's or yesterday's entry", async (t) => {
  const f = await fixture(t);
  const { today, yesterday, available } = await f.db
    .prepare(
      `SELECT date('now', '+8 hours') AS today,
      date('now', '+8 hours', '-1 day') AS yesterday,
      date('now', '+8 hours', '-2 days') AS available`,
    )
    .first();
  await f.db
    .prepare(
      `INSERT INTO mascot_notes(note_key, content, version)
      VALUES (?, '今天的日记', 1), (?, '昨天的日记', 2), ('memory', '原有长期记忆', 4)`,
    )
    .bind(today, yesterday)
    .run();
  const sql = await readFile(
    new URL(
      "../migrations/0015_merge_mascot_memory_into_diary.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await applyMigration(f.db, sql);
  await f.now(`${today}T01:00:00Z`);
  await f.setup();
  const response = await f.send("GET", diary + "?date=" + available);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).note, {
    content: "原有长期记忆",
    version: 4,
  });
  const { results } = await f.db
    .prepare(
      "SELECT note_key, content FROM mascot_notes ORDER BY note_key DESC",
    )
    .all();
  assert.deepEqual(results, [
    { note_key: today, content: "今天的日记" },
    { note_key: yesterday, content: "昨天的日记" },
    { note_key: available, content: "原有长期记忆" },
  ]);
});

test("a small context window keeps the latest diary text without overrunning the prompt or changing the note", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      if (body.tools?.length && body.messages.at(-1).role === "user")
        return completion("", body, ["read_plans"]);
      return completion("好。", body);
    },
  });
  await f.setup();
  const limit = 800;
  const provider = await f.send("PUT", "/api/settings/llm-providers", {
    id: model.providerId,
    name: "测试模型",
    protocol: "openai",
    baseUrl: "https://chat.test/v1",
    defaultModel: model.model,
    apiKey: "fixture",
    models: [{ id: model.model, inputTokenLimit: limit }],
  });
  assert.equal(provider.status, 200);
  const content = "最近的会面。" + '记录"\n'.repeat(600) + "很早的细节。";
  assert.equal(
    (await f.send("PUT", diary, { content, version: 0 })).status,
    200,
  );
  const opts = { ...model, space: "mascot", includeContext: false };
  const question = "你好";
  const answer = await f.send("POST", send, { ...opts, content: question });
  assert.equal(answer.status, 200, await answer.clone().text());
  const { messages } = requests[0];
  assert.equal(messages.at(-1).content, question);
  assert.match(messages[0].content, /最近的会面/);
  assert.doesNotMatch(messages[0].content, /很早的细节/);
  assert.ok(
    messages.reduce((n, m) => n + messageTokens(m.content), 64) <= limit,
  );
  const memory = messages[0].content.split("以用户最新的表达为准。\n").at(-1);
  assert.match(JSON.parse(memory), /最近的会面/);
  assert.equal(
    (await (await f.send("GET", diary)).json()).note.content,
    content,
  );
  const tooLong = await f.send("POST", send, {
    ...opts,
    content: "问".repeat(limit),
  });
  assert.equal(tooLong.status, 400);
  assert.equal(requests.length, 1);
  const lookup = await f.send("POST", send, {
    ...opts,
    includeContext: true,
    content: "看一下计划",
  });
  assert.equal(lookup.status, 200, await lookup.clone().text());
  assert.equal(requests.length, 3);
  assert.equal(requests.at(-1).messages.at(-1).role, "tool");
  for (const request of requests.slice(1)) {
    const toolsCost = request.tools.reduce(
      (n, tool) => n + messageTokens(JSON.stringify(tool.function)),
      0,
    );
    const total = request.messages.reduce(
      (n, m) =>
        n +
        messageTokens(m.content ?? "") +
        (m.tool_calls ? messageTokens(JSON.stringify(m.tool_calls)) : 0),
      64 + toolsCost,
    );
    assert.ok(total <= limit, `estimated ${total} exceeds ${limit}`);
  }
});
