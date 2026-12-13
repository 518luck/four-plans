import assert from "node:assert/strict";
import { test } from "node:test";
import { completion } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

test("one mascot conversation per Shanghai day shares history, diary and proactive replies", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      return completion("好，记下了。", body, [], {
        prompt_tokens: requests.length * 100,
        completion_tokens: 5,
      });
    },
  });
  const conversation = "/api/assistant/conversation";
  async function json(method, path, body, status = 200) {
    const result = await f.send(method, path, body);
    assert.equal(result.status, status, await result.clone().text());
    return result.json();
  }
  await json("GET", conversation, undefined, 401);
  await f.setup();
  assert.deepEqual(await json("GET", conversation), {
    date: "2026-10-13",
    persona: "general",
    messages: [],
  });
  const binding = { providerId: "fixture", model: "fixture-model" };
  await json("PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试模型",
    protocol: "openai",
    baseUrl: "https://chat.test/v1",
    defaultModel: binding.model,
    apiKey: "test-key",
  });
  await json("PUT", "/api/assistant/settings", binding);
  await json("PUT", "/api/assistant/diary", {
    content: "保留日记里的蓝色便签。",
    version: 0,
  });
  await f.create("today", "2026-10-13", "今天的项目计划");

  const pastId = "1".repeat(24);
  const earlier = "2026-10-13T00:10:00.000Z";
  await f.db.batch([
    f.db
      .prepare(
        `INSERT INTO ai_chat_sessions
          (id, title, space, provider_id, model, created_at, updated_at)
         VALUES (?, '已有多云对话', 'mascot', ?, 'old-model', ?, ?)`,
      )
      .bind(pastId, binding.providerId, earlier, earlier),
    f.db
      .prepare(
        `INSERT INTO ai_chat_messages (id, session_id, role, content, model, created_at)
                  VALUES (?, ?, 'user', '独立会话的消息', '', ?)`,
      )
      .bind("2".repeat(24), pastId, earlier),
  ]);

  const send = (input) =>
    json("POST", "/api/chat/send", {
      ...binding,
      space: "mascot",
      ...input,
    });
  const started = await send({ content: "已经确认会议时间" });
  assert.notEqual(started.session.id, pastId);
  const first = await json("POST", "/api/chat/send", {
    sessionId: started.session.id,
    content: "继续准备会议",
  });
  assert.equal(first.session.id, started.session.id);
  assert.equal(first.session.model, binding.model);
  assert.equal(requests[0].model, binding.model);
  assert.ok(
    requests[1].messages.some(({ content }) => content === "已经确认会议时间"),
  );
  assert.ok(
    !requests[1].messages.some(({ content }) => content === "独立会话的消息"),
  );
  const archived = await json("GET", `/api/chat/sessions/${pastId}`);
  assert.equal(archived.messages[0].content, "独立会话的消息");
  assert.match(requests[0].messages[0].content, /蓝色便签/);
  assert.ok(
    requests[0].tools.some((tool) => tool.function.name === "read_plans"),
  );
  assert.doesNotMatch(requests[0].messages[0].content, /今天的项目计划/);

  const opening = {
    content: "好，继续聊",
    requestId: "a".repeat(32),
    opening: await json("POST", "/api/assistant/small-talk", { scene: "welcome" }),
  };
  assert.match(requests.pop().messages[1].content, /蓝色便签/);
  const second = await send(opening);
  assert.equal(second.session.id, first.session.id);
  assert.deepEqual(await send(opening), second);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].tools, undefined);
  assert.doesNotMatch(requests[2].messages[0].content, /今天的项目计划/);

  const direct = await send({ content: "今天还有哪些计划？" });
  assert.equal(direct.session.id, first.session.id);
  assert.ok(
    requests[3].tools.some((tool) => tool.function.name === "read_plans"),
  );
  assert.doesNotMatch(requests[3].messages[0].content, /今天的项目计划/);

  const today = await json("GET", conversation);
  assert.equal(today.messages.length, 9);
  assert.equal(today.messages[4].content, opening.opening.text);
  assert.deepEqual(today.messages[1].usage, started.assistantMessage.usage);
  assert.equal(today.messages[1].usage.contextTokens, 105);
  assert.equal(today.messages.at(-1).usage.contextTokens, 405);
  assert.equal(today.messages.at(-1).usage.turn.totalTokens, 405);
  assert.deepEqual(
    today.messages
      .filter(({ role }) => role === "user")
      .map(({ content }) => content),
    ["已经确认会议时间", "继续准备会议", "好，继续聊", "今天还有哪些计划？"],
  );
  await json("PUT", "/api/assistant/settings", { mascotPersona: "warm_cheer" });
  const updated = await json("GET", conversation);
  assert.equal(updated.persona, "warm_cheer");
  assert.deepEqual(updated.messages, today.messages);
  await f.now("2026-10-13T16:00:00.000Z");
  assert.deepEqual(await json("GET", conversation), {
    date: "2026-10-14",
    persona: "warm_cheer",
    messages: [],
  });
  const next = await send({
    sessionId: first.session.id,
    content: "换一天再聊",
  });
  assert.notEqual(next.session.id, first.session.id);
  assert.equal(next.session.persona, updated.persona);
  assert.match(requests[4].messages[0].content, /蓝色便签/);
  assert.ok(
    !requests[4].messages.some(({ content }) => content === "继续准备会议"),
  );
});
