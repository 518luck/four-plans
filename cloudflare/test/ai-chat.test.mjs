import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";

const sessions = "/api/chat/sessions";
const sendPath = "/api/chat/send";
const missingId = "0".repeat(24);
const binding = { providerId: "fixture", model: "chat-model" };

async function json(f, method, path, body, status = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, status, await response.clone().text());
  return status === 204 ? undefined : response.json();
}

async function addProvider(f) {
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: binding.model,
  });
}

function completion(content) {
  return Response.json({ choices: [{ message: { content } }] });
}

test("reasoning effort applies to one turn in the selected model's protocol", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls.push(await request.json());
      return new URL(request.url).pathname.endsWith("/messages")
        ? Response.json({ content: [{ type: "text", text: "ok" }] })
        : completion("ok");
    },
  });
  await f.setup();
  await addProvider(f);
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: "native",
    name: "Native",
    protocol: "anthropic",
    apiKey: "fixture-key",
    baseUrl: "https://native.local.test",
  });
  const input = {
    content: "hello",
    includeContext: false,
    providerId: binding.providerId,
  };
  const send = (patch, status) =>
    json(f, "POST", sendPath, { ...input, ...patch }, status);
  const first = await send({ model: "o3", reasoningEffort: "high" });
  assert.equal(calls.at(-1).reasoning_effort, "high");
  const sessionId = first.session.id;
  await send({ sessionId });
  assert.equal(calls.at(-1).reasoning_effort, "low");
  await send({ sessionId, model: "gpt-5.4", reasoningEffort: "xhigh" });
  assert.equal(calls.at(-1).reasoning_effort, "xhigh");
  assert.ok(calls.at(-1).max_completion_tokens);
  assert.equal(calls.at(-1).max_tokens, undefined);
  await send({ sessionId, model: "deepseek-flash", reasoningEffort: "none" });
  assert.deepEqual(calls.at(-1).thinking, { type: "disabled" });
  assert.equal(calls.at(-1).reasoning_effort, undefined);
  await send({ sessionId, reasoningEffort: "max" });
  assert.equal(calls.at(-1).reasoning_effort, "max");
  await send({ sessionId });
  assert.equal(calls.at(-1).reasoning_effort, "high");
  assert.equal(calls.at(-1).thinking, undefined);
  await send({
    sessionId,
    providerId: "native",
    model: "claude-sonnet-5-5",
    reasoningEffort: "low",
  });
  assert.deepEqual(calls.at(-1).output_config, { effort: "low" });
  assert.equal(calls.at(-1).reasoning_effort, undefined);
  await send({ sessionId, providerId: "native" });
  assert.deepEqual(calls.at(-1).output_config, { effort: "high" });
  await send({ model: "gpt-4o-mini" });
  assert.equal(calls.at(-1).reasoning_effort, undefined);
  assert.equal(calls.at(-1).max_tokens, 2048);
  assert.equal(calls.at(-1).messages[0].role, "system");
  const count = calls.length;
  for (const patch of [
    { model: "gpt-4o-mini", reasoningEffort: "low" },
    { model: "gpt-5-chat-latest", reasoningEffort: "low" },
    { model: "gpt-6.2-sol", reasoningEffort: "none" },
    { model: "deepseek-flash", reasoningEffort: "medium" },
    { model: "o3", reasoningEffort: null },
    { providerId: "native", model: "o3", reasoningEffort: "low" },
  ])
    await send({ ...patch, sessionId }, 400);
  assert.equal(calls.length, count);
});

async function* chatEvents(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /^application\/x-ndjson/);
  let pending = "";
  for await (const chunk of response.body.pipeThrough(
    new TextDecoderStream(),
  )) {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop();
    for (const line of lines) yield JSON.parse(line);
  }
  assert.equal(pending, "");
}

test("board and chat page sends use the same model defaults across transports", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      if (!body.stream) return completion("ok");
      return new Response(
        'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await f.setup();
  await addProvider(f);
  const input = {
    ...binding,
    model: "gpt-5.4",
    content: "hello",
    includeContext: false,
  };
  await json(f, "POST", sendPath, input);
  const stream = await f.send("POST", sendPath, input, {
    Accept: "application/x-ndjson",
  });
  const events = await Array.fromAsync(chatEvents(stream));
  assert.equal(events.at(-1).type, "done");

  const [chat, board] = calls;
  assert.equal(chat.reasoning_effort, "none");
  assert.equal(chat.max_completion_tokens, 4096);
  assert.equal(chat.max_tokens, undefined);
  assert.equal(chat.messages[0].role, "developer");
  assert.deepEqual(board, { ...chat, stream: true });
});

test(
  "chat streams text before upstream completion and commits only successful turns",
  { timeout: 30000 },
  async (t) => {
    const acceptStream = { Accept: "application/x-ndjson" };
    const encoder = new TextEncoder();
    let upstream;
    let sentBody;
    const f = await fixture(t, {
      outboundService: async (request) => {
        sentBody = await request.json();
        assert.equal(sentBody.stream, true);
        return new Response(
          new ReadableStream({
            start(controller) {
              upstream = controller;
              write({ choices: [{ delta: { content: "第一段。" } }] });
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        );
      },
    });
    function write(event) {
      upstream.enqueue(
        encoder.encode(
          "data: " +
            (event === "[DONE]" ? event : JSON.stringify(event)) +
            "\n\n",
        ),
      );
    }
    function finish() {
      write({ choices: [{ delta: {}, finish_reason: "stop" }] });
      write("[DONE]");
      upstream.close();
    }
    await f.setup();
    await addProvider(f);
    const input = { ...binding, content: "请给个建议", includeContext: false };
    const send = async (body) =>
      chatEvents(await f.send("POST", sendPath, body, acceptStream));
    const invalid = await f.send(
      "POST",
      sendPath,
      { ...input, content: "" },
      acceptStream,
    );
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /消息/);

    const stream = await send({
      ...input,
      model: "deepseek-flash",
      reasoningEffort: "max",
    });
    assert.deepEqual((await stream.next()).value, {
      type: "delta",
      text: "第一段。",
    });
    assert.equal(sentBody.reasoning_effort, "max");
    assert.deepEqual((await json(f, "GET", sessions)).sessions, []);
    write({ choices: [{ delta: { content: "\n第二段。" } }] });
    finish();
    assert.deepEqual((await stream.next()).value, {
      type: "delta",
      text: "\n第二段。",
    });
    const done = (await stream.next()).value;
    assert.equal(done.type, "done");
    assert.equal(done.result.assistantMessage.content, "第一段。\n第二段。");
    assert.equal((await stream.next()).done, true);
    const { session, userMessage, assistantMessage } = done.result;
    const history = () => json(f, "GET", sessions + "/" + session.id);
    assert.deepEqual((await history()).messages, [
      userMessage,
      assistantMessage,
    ]);

    const failed = await send({ sessionId: session.id, content: "后续提问" });
    assert.equal((await failed.next()).value.type, "delta");
    write({ error: { message: "上游已中断" } });
    upstream.close();
    assert.equal((await failed.next()).value.type, "error");
    assert.equal((await failed.next()).done, true);
    assert.deepEqual((await history()).messages, [
      userMessage,
      assistantMessage,
    ]);

    const requestId = "e".repeat(32);
    const stopped = await send({
      sessionId: session.id,
      content: "停止这条",
      requestId,
    });
    assert.equal((await stopped.next()).value.type, "delta");
    await json(f, "DELETE", sendPath + "/" + requestId, undefined, 204);
    finish();
    const stop = (await stopped.next()).value;
    assert.equal(stop.type, "error");
    assert.equal(stop.status, 499);
    assert.equal(stop.code, "cancelled");
    assert.equal((await stopped.next()).done, true);
    assert.deepEqual((await history()).messages, [
      userMessage,
      assistantMessage,
    ]);
  },
);

test("chat endpoints require login and validate session settings and sends", async (t) => {
  const f = await fixture(t);
  for (const [method, path, body] of [
    ["GET", sessions],
    ["GET", sessions + "/" + missingId],
    ["PATCH", sessions + "/" + missingId, { title: "新标题" }],
    ["DELETE", sessions + "/" + missingId],
    ["POST", sendPath, { content: "你好" }],
    ["DELETE", sendPath + "/" + "a".repeat(32)],
  ]) {
    await json(f, method, path, body, 401);
  }
  await f.setup();
  assert.deepEqual(await json(f, "GET", sessions), {
    sessions: [],
    nextCursor: null,
  });
  const missing = await json(f, "POST", sendPath, { content: "你好" }, 400);
  assert.equal(missing.error, "请先选择一个已配置的模型");
  await json(f, "GET", sessions + "/" + missingId, undefined, 404);
  await json(f, "PATCH", sessions + "/" + missingId, { title: "新标题" }, 404);
  await json(f, "DELETE", sessions + "/" + missingId, undefined, 404);
  await json(
    f,
    "POST",
    sendPath,
    { sessionId: missingId, content: "你好" },
    404,
  );

  for (const fields of [
    { content: "" },
    { content: "字".repeat(4001) },
    { content: 3 },
    { persona: "toString" },
    { includeContext: "false" },
    { requestId: "bad" },
    { providerId: "unknown", model: "other" },
    { providerId: "fixture", model: "invalid model" },
  ]) {
    await json(f, "POST", sendPath, { content: "你好", ...fields }, 400);
  }
  assert.deepEqual(await json(f, "GET", sessions), {
    sessions: [],
    nextCursor: null,
  });
});

test(
  "an authenticated stop blocks a successful late model reply from creating a session",
  { timeout: 30000 },
  async (t) => {
    const started = Promise.withResolvers();
    const reply = Promise.withResolvers();
    const f = await fixture(t, {
      outboundService: async () => {
        started.resolve();
        await reply.promise;
        return completion("这条回复已经取消。");
      },
    });
    await f.setup();
    await addProvider(f);
    const requestId = "a".repeat(32);
    const pending = json(
      f,
      "POST",
      sendPath,
      {
        ...binding,
        requestId,
        includeContext: false,
        content: "等待回复",
      },
      499,
    );
    try {
      await started.promise;
      await json(f, "DELETE", sendPath + "/" + requestId, undefined, 204);
    } finally {
      reply.resolve();
    }
    assert.equal((await pending).code, "cancelled");
    assert.deepEqual(await json(f, "GET", sessions), {
      sessions: [],
      nextCursor: null,
    });
    assert.equal(
      await f.db
        .prepare("SELECT COUNT(*) AS count FROM ai_chat_messages")
        .first("count"),
      0,
    );
  },
);

test("a committed send wins a later cancellation and a retry saves no duplicates", async (t) => {
  let upstreamCalls = 0;
  const f = await fixture(t, {
    outboundService: () => {
      upstreamCalls++;
      return completion("已完成的回复");
    },
  });
  await f.setup();
  await addProvider(f);
  const requestId = "1".repeat(32);
  const input = {
    ...binding,
    includeContext: false,
    content: "你好",
    requestId,
  };
  const sent = await json(f, "POST", sendPath, input);
  const stop = await json(
    f,
    "DELETE",
    sendPath + "/" + requestId,
    undefined,
    409,
  );
  assert.equal(stop.code, "already_completed");
  const retry = await json(f, "POST", sendPath, input, 409);
  assert.equal(retry.code, "already_completed");
  assert.equal(upstreamCalls, 1);
  assert.deepEqual(
    (await json(f, "GET", sessions + "/" + sent.session.id)).messages,
    [sent.userMessage, sent.assistantMessage],
  );
});

test("history retrieves every session across timestamp ties even if the cursor session is deleted", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const stamp = "2026-10-13T01:00:00.000Z";
  await f.db
    .prepare(
      `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 103)
     INSERT INTO ai_chat_sessions (id,title,created_at,updated_at)
     SELECT printf('%024x',n), printf('对话 %d',n), ?1, ?1 FROM seq`,
    )
    .bind(stamp)
    .run();
  const first = await json(f, "GET", sessions);
  assert.equal(first.sessions.length, 100);
  assert.equal(first.sessions[0].title, "对话 103");
  assert.equal(first.sessions.at(-1).title, "对话 4");
  assert.ok(first.nextCursor);
  await json(
    f,
    "DELETE",
    sessions + "/" + first.sessions.at(-1).id,
    undefined,
    204,
  );
  const next = await json(
    f,
    "GET",
    sessions + "?cursor=" + encodeURIComponent(first.nextCursor),
  );
  assert.deepEqual(
    next.sessions.map(({ title }) => title),
    ["对话 3", "对话 2", "对话 1"],
  );
  assert.equal(next.nextCursor, null);
  await json(f, "GET", sessions + "?cursor=invalid", undefined, 400);
});

test("chat saves ordered turns, shares context and personas, and supports rename and cascade delete", async (t) => {
  const upstream = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      assert.equal(new URL(request.url).pathname, "/v1/chat/completions");
      assert.equal(request.headers.get("authorization"), "Bearer fixture-key");
      upstream.push(await request.json());
      return completion("这是 **具体建议**");
    },
  });
  await f.setup();
  await addProvider(f);
  await json(f, "PUT", "/api/assistant/settings", {
    ...binding,
    persona: "warm_cheer",
  });
  await f.create("today", "2026-10-13", "准备汇报");
  await json(f, "PUT", "/api/quit/profile", {
    startedAt: "2026-10-10T00:00:00Z",
    cigarettesPerDay: 20,
    cigarettesPerPack: 20,
    pricePerPack: 24,
  });
  const content = "字".repeat(26) + "。第二句话。";
  const first = await json(f, "POST", sendPath, {
    content: " " + content + " ",
  });
  const id = first.session.id;
  const path = sessions + "/" + id;
  assert.equal(first.session.title, "字".repeat(24));
  assert.equal(first.session.persona, "warm_cheer");
  assert.equal(first.session.includeContext, true);
  assert.equal(first.session.model, binding.model);
  assert.equal(first.userMessage.content, content);
  assert.equal(first.assistantMessage.model, binding.model);
  assert.equal(upstream[0].max_tokens, 2048);
  assert.match(upstream[0].messages[0].content, /可爱鼓励者/);
  assert.match(upstream[0].messages[0].content, /准备汇报/);
  assert.match(upstream[0].messages[0].content, /本轮无烟/);
  assert.doesNotMatch(upstream[0].messages[0].content, /方括号情绪标签/);

  const patched = await json(f, "PATCH", path, {
    title: "  汇报计划  ",
    persona: "quit_coach",
    includeContext: false,
    model: "second-model",
  });
  assert.equal(patched.title, "汇报计划");
  for (const fields of [
    { title: " " },
    { title: "字".repeat(81) },
    { model: "bad id" },
    { providerId: "missing" },
  ]) {
    await json(f, "PATCH", path, fields, 400);
  }
  const followUp = "接下来要做什么？";
  const second = await json(f, "POST", sendPath, {
    sessionId: id,
    content: followUp,
  });
  assert.deepEqual(second.session, patched);
  const [system, ...conversation] = upstream[1].messages;
  assert.equal(upstream[1].model, "second-model");
  assert.match(system.content, /戒烟监督者/);
  assert.doesNotMatch(system.content, /准备汇报|本轮无烟/);
  assert.deepEqual(conversation, [
    { role: "user", content },
    { role: "assistant", content: first.assistantMessage.content },
    { role: "user", content: followUp },
  ]);
  assert.deepEqual(await json(f, "GET", sessions), {
    sessions: [second.session],
    nextCursor: null,
  });
  assert.deepEqual(await json(f, "GET", path), {
    session: second.session,
    messages: [
      first.userMessage,
      first.assistantMessage,
      second.userMessage,
      second.assistantMessage,
    ],
  });
  await json(f, "DELETE", path, undefined, 204);
  await json(f, "GET", path, undefined, 404);
  assert.deepEqual(await json(f, "GET", sessions), {
    sessions: [],
    nextCursor: null,
  });
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS count FROM ai_chat_messages")
      .first("count"),
    0,
  );
});

test("chat sends only the latest 24 messages and persists nothing on upstream failure", async (t) => {
  let fail = false;
  let sent;
  const f = await fixture(t, {
    outboundService: async (request) => {
      sent = await request.json();
      return fail
        ? new Response("Unavailable", { status: 503 })
        : completion("收到。");
    },
  });
  await f.setup();
  await addProvider(f);
  const options = { ...binding, includeContext: false };
  fail = true;
  const unavailable = await json(
    f,
    "POST",
    sendPath,
    { ...options, content: "失败的首轮" },
    400,
  );
  assert.match(unavailable.error, /HTTP 503/);
  assert.deepEqual(await json(f, "GET", sessions), {
    sessions: [],
    nextCursor: null,
  });
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS count FROM ai_chat_messages")
      .first("count"),
    0,
  );

  fail = false;
  const { session } = await json(f, "POST", sendPath, {
    ...options,
    content: "第 0 条",
  });
  for (let index = 1; index <= 13; index++) {
    await json(f, "POST", sendPath, {
      sessionId: session.id,
      content: `第 ${index} 条`,
    });
  }
  assert.equal(sent.messages.length, 26);
  assert.deepEqual(sent.messages[1], { role: "user", content: "第 1 条" });
  assert.deepEqual(sent.messages.at(-1), { role: "user", content: "第 13 条" });
  const path = sessions + "/" + session.id;
  const before = await json(f, "GET", path);
  assert.equal(before.messages.length, 28);
  fail = true;
  await json(
    f,
    "POST",
    sendPath,
    {
      sessionId: session.id,
      content: "失败的后续消息",
      persona: "strict_coach",
    },
    400,
  );
  assert.deepEqual(await json(f, "GET", path), before);
});
