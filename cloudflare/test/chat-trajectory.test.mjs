import { test } from "vitest";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture, applyMigration } from "./fixture.mjs";
import { chatEvents, completion, disableChatTitles } from "./chat-fixture.mjs";

const send = "/api/chat/send";
const input = {
  providerId: "fixture",
  model: "fixture-model",
  content: "查看记录",
};
const stream = { Accept: "application/x-ndjson; trajectory=1" };
const path = (id) => "/api/chat/sessions/" + id;
async function setup(t, outboundService, overrides) {
  const f = await fixture(t, { outboundService, ...overrides });
  await f.setup();
  await disableChatTitles(f);
  const response = await f.send("PUT", "/api/settings/llm-providers", {
    id: input.providerId,
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: input.model,
  });
  assert.equal(response.status, 200, await response.text());
  return f;
}
async function events(response) {
  const frames = [];
  for await (const event of chatEvents(response)) frames.push(event);
  return frames;
}

test("chat respects the requested JSON or NDJSON response format", async (t) => {
  const f = await setup(t, async (req) => completion("回答", await req.json()));
  for (const Accept of [
    "application/json, application/x-ndjson;q=0",
    "application/x-ndjson;q=0.1, application/json",
    "application/x-ndjson-extra",
  ]) {
    const response = await f.send("POST", send, input, { Accept });
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("Content-Type"),
      /^application\/json\b/,
      Accept,
    );
    assert.equal((await response.json()).assistantMessage.content, "回答");
  }
});

test("only the selected NDJSON media type can opt in to trajectory events", async (t) => {
  const f = await setup(t, async (req) => completion("回答", await req.json()));
  for (const [Accept, trace] of [
    ["application/x-ndjson; trajectory=10", false],
    ["application/x-ndjson, text/plain; trajectory=1", false],
    ["application/x-ndjson; trajectory=1; q=0, application/x-ndjson", false],
    ['Application/X-NDJSON; Trajectory="1"', true],
  ]) {
    const response = await f.send("POST", send, input, { Accept });
    assert.match(
      response.headers.get("Content-Type"),
      /^application\/x-ndjson\b/,
      Accept,
    );
    const frames = await events(response);
    assert.equal(frames.at(-1).type, "done");
    assert.equal(
      frames.some((frame) => frame.type === "trajectory"),
      trace,
      Accept,
    );
  }
});

test("DSH records parallel calls once, streams before text and replays the same sanitized rows", async (t) => {
  const calls = [];
  const f = await setup(t, async (req) => {
    const body = await req.json();
    calls.push(body);
    return completion(
      "任务已找到",
      body,
      calls.length === 1 ? ["read_plans", "read_quit_summary"] : [],
      {
        prompt_tokens: 100,
        completion_tokens: 30,
        completion_tokens_details: { reasoning_tokens: 5 },
        total_tokens: 130,
      },
    );
  });
  await f.create("today", "2026-10-13", "完成项目说明");
  const requestId = "a".repeat(32);
  const frames = await events(
    await f.send("POST", send, { ...input, requestId }, stream),
  );
  assert.equal(frames.at(-1).type, "done", JSON.stringify(frames.at(-1)));
  const { session, assistantMessage } = frames.at(-1).result;
  assert.equal(assistantMessage.id, requestId);
  assert.equal(calls.length, 2);
  assert.equal(frames[0].type, "trajectory");
  assert.equal(
    frames
      .filter((e) => e.type === "delta")
      .map((e) => e.text)
      .join(""),
    assistantMessage.content,
  );
  const trace = frames.filter((e) => e.type === "trajectory");
  assert.ok(trace.some((frame) => frame.record.preparingTool));
  const records = new Map();
  for (const [i, frame] of trace.entries()) {
    assert.equal(frame.seq, i + 1);
    assert.equal(frame.runId, requestId);
    records.set(frame.record.id, frame.record);
  }
  const rows = [...records.values()];
  assert.deepEqual(
    rows.map((r) => r.kind),
    ["system", "user", "message", "tool", "tool", "message"],
  );
  assert.deepEqual(
    rows.map((r) => r.step),
    [1, 1, 1, 1, 1, 2],
  );
  assert.deepEqual(
    rows.slice(3, 5).map((r) => r.toolName),
    ["read_plans", "read_quit_summary"],
  );
  assert.deepEqual(
    rows.filter((r) => r.kind === "message").map((r) => r.inputContext),
    calls.map(({ messages }) => ({
      history: 0,
      toolResults: messages.filter((m) => m.role === "tool").length,
      systemChars: messages[0].content.length,
      foldedSkills: 0,
    })),
  );
  assert.doesNotMatch(JSON.stringify(calls), /inputContext|foldedSkills|watchdog/);
  assert.match(rows[3].text, /完成项目说明/);
  assert.equal(JSON.parse(rows[3].schema).name, "read_plans");
  for (const row of rows.slice(2)) {
    assert.equal(row.state, "complete");
    assert.ok(row.startedAt <= row.endedAt);
    assert.ok(
      trace.some((f) => f.record.id === row.id && f.record.state === "running"),
    );
    if (row.kind === "message") {
      assert.ok(
        row.firstTokenAt >= row.startedAt && row.firstTokenAt <= row.endedAt,
      );
      assert.equal(row.usage.totalTokens, 130);
      assert.equal(row.usage.reasoning, 5);
    }
  }
  assert.doesNotMatch(
    JSON.stringify(trace),
    /fixture-key|chat\.local\.test|Bearer /,
  );
  const url = path(session.id);
  const detail = await (await f.send("GET", url)).json();
  assert.equal(detail.messages.length, 2);
  assert.deepEqual(
    assistantMessage.toolCalls,
    rows.slice(3, 5).map(({ id, toolName, toolLabel, state }) => ({
      id,
      toolName,
      label: toolLabel,
      state,
      replyOffset: 0,
    })),
  );
  assert.deepEqual(
    assistantMessage.toolCalls.map((call) => call.label),
    ["查看近期计划", "查看戒烟进度"],
  );
  assert.deepEqual(detail.messages[1], assistantMessage);
  assert.equal(detail.messages[0].toolCalls, undefined);
  assert.doesNotMatch(JSON.stringify(detail), /trajectory|call_0/);
  assert.doesNotMatch(
    JSON.stringify(detail),
    /完成项目说明|schema|args|tool_calls_json/,
  );
  const history = await (await f.send("GET", url + "/trajectory")).json();
  assert.deepEqual(history, {
    nextCursor: null,
    runs: [{ id: requestId, turn: 1, state: "complete", records: rows }],
  });
  assert.equal(
    (await f.send("GET", url + "/trajectory?before=bad")).status,
    400,
  );
  assert.equal(
    (await f.send("GET", url + "/trajectory", undefined, { Cookie: "" }))
      .status,
    401,
  );
  assert.equal((await f.send("DELETE", url)).status, 204);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) n FROM ai_chat_trajectories")
      .first("n"),
    0,
  );
  assert.equal((await f.send("GET", url + "/trajectory")).status, 404);
});

test("轨迹区分通过、复查相同和重复拦截，校验失败不记录通过", async (t) => {
  const steps = [
    ["read_plans"],
    ["read_plans"],
    ["read_plans", { name: "read_quit_summary", args: { invalid: true } }],
  ];
  const f = await setup(t, async (req) =>
    completion("结束", await req.json(), steps.shift()),
  );
  const { session } = await (await f.send("POST", send, input)).json();
  const { runs } = await (
    await f.send("GET", path(session.id) + "/trajectory")
  ).json();
  const calls = runs[0].records.filter((row) => row.kind === "tool");
  assert.deepEqual(
    calls.map(({ state, watchdog }) => [state, watchdog]),
    [
      ["complete", "passed"],
      ["complete", "unchanged"],
      ["failed", "blocked"],
      ["failed", undefined],
    ],
  );
  assert.match(
    calls[3].text,
    /invalid arguments: "invalid" is not a declared property \(additionalProperties: false\)/,
  );
  assert.equal(calls[3].errorName, "ToolArgsError");
  assert.equal(calls[3].errorCode, "INVALID_ARGS");
  assert.equal(calls[0].errorName, undefined);
  assert.equal(calls[0].errorCode, undefined);
});

test("公开思考超过 24000 字符后仍持续推送并可完整回看", async (t) => {
  const chunks = ["思".repeat(24000), "仍在继续", "结束"];
  const thought = chunks.join("");
  const f = await setup(
    t,
    async () =>
      new Response(
        [
          ...chunks.map((reasoning_content) => ({ reasoning_content })),
          { content: "回答" },
        ]
          .map(
            (delta) =>
              "data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\n",
          )
          .join("") + "data: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  );
  const frames = await events(
    await f.send("POST", send, { ...input, includeContext: false }, stream),
  );
  const live = frames.map((frame) => frame.thinkingDelta).join("");
  assert.equal(live.length, thought.length);
  assert.equal(live, thought);
  const { session, assistantMessage } = frames.at(-1).result;
  assert.equal(assistantMessage.thinking[0].text, thought);
  const detail = await (await f.send("GET", path(session.id))).json();
  assert.deepEqual(detail.messages[1].thinking, assistantMessage.thinking);
  const { runs } = await (
    await f.send("GET", path(session.id) + "/trajectory")
  ).json();
  assert.equal(runs[0].records.at(-1).thinking, thought);
});

test("text-only stream separates reported thinking from chat and keeps failed sends out of messages", async (t) => {
  let fail = false;
  const f = await setup(t, async () => {
    if (fail) return new Response("", { status: 400 });
    return new Response(
      'data: {"choices":[{"delta":{"reasoning_content":"公开思考"}}]}\n\ndata: {"choices":[{"delta":{"content":"回答"}}]}\n\ndata: [DONE]\n\n',
      { headers: { "Content-Type": "text/event-stream" } },
    );
  });
  const request = { ...input, includeContext: false };
  const frames = await events(await f.send("POST", send, request, stream));
  assert.equal(frames.at(-1).type, "done");
  const { session, assistantMessage } = frames.at(-1).result;
  assert.equal(assistantMessage.content, "回答");
  assert.equal(assistantMessage.thinking[0].text, "公开思考");
  assert.ok(frames.some((frame) => frame.thinkingDelta === "公开思考"));
  fail = true;
  const failed = await events(
    await f.send("POST", send, { ...request, sessionId: session.id }, stream),
  );
  assert.equal(failed.at(-1).type, "error");
  const url = path(session.id);
  const { runs } = await (await f.send("GET", url + "/trajectory")).json();
  assert.equal(runs[0].records.at(-1).thinking, "公开思考");
  assert.equal(runs[1].state, "failed");
  assert.equal(runs[1].records.at(-1).state, "failed");
  assert.equal(runs[1].records.at(-1).inputContext.history, 2);
  assert.equal(runs[1].records.at(-1).inputContext.toolResults, 0);
  const { messages } = await (await f.send("GET", url)).json();
  assert.equal(messages.length, 2);
  assert.equal(messages[0].thinking, undefined);
  assert.deepEqual(messages[1], assistantMessage);
});

test("两段思考分别在准备工具和输出正文时停止计时，重开会话保留各自的耗时", async (t) => {
  let step = 0;
  const f = await setup(t, async (req) => {
    const first = ++step === 1;
    const delta = { reasoning_content: first ? "检查计划" : "再次确认" };
    const response = completion(
      "查好了。",
      await req.json(),
      first ? ["read_plans"] : [],
    );
    return new Response(
      "data: " +
        JSON.stringify({ choices: [{ delta }] }) +
        "\n\n" +
        (await response.text()),
      { headers: response.headers },
    );
  });
  const frames = await events(await f.send("POST", send, input, stream));
  assert.equal(frames.at(-1).type, "done", JSON.stringify(frames.at(-1)));
  const { assistantMessage, session } = frames.at(-1).result;
  const thoughts = assistantMessage.thinking;
  assert.equal(thoughts.length, 2);
  for (const [index, thought] of thoughts.entries()) {
    const delta = frames.findIndex(
      (frame) => frame.id === thought.id && frame.thinkingDelta,
    );
    const start = frames[delta - 1].record;
    assert.equal(start.id, thought.id);
    assert.equal(start.thinkingStartedAt, start.firstTokenAt);
    assert.equal(start.thinkingDurationMs, undefined);
    const stop = frames[delta + 1].record;
    assert.equal(stop.id, thought.id);
    assert.equal(stop.state, "running");
    assert.equal(stop.text, "");
    if (index === 0) assert.equal(stop.preparingTool, true);
    else assert.equal(frames[delta + 2].type, "delta");
    assert.ok(stop.thinkingDurationMs >= 0);
    assert.equal(thought.durationMs, stop.thinkingDurationMs);
    assert.equal(thought.startedAt, undefined);
    assert.equal(thought.afterTools, index);
  }
  const { messages } = await (await f.send("GET", path(session.id))).json();
  assert.deepEqual(messages[1].thinking, thoughts);
});

test("工具摘要按可见正文分组，重开会话能还原位置且不会进入后续模型输入", async (t) => {
  const requests = [];
  const first = "  我查查📅。\n\n";
  const second = "再看看戒烟进度。";
  const f = await setup(t, async (req) => {
    const body = await req.json();
    requests.push(body);
    if (requests.length > 2) return completion("查好了。", body);
    const plan = requests.length === 1;
    const name = plan ? "read_plans" : "read_quit_summary";
    const delta = {
      reasoning_content: plan ? "检查计划" : "再次确认",
      content: plan ? first : second,
      tool_calls: [
        {
          index: 0,
          id: "call_0",
          type: "function",
          function: { name, arguments: "{}" },
        },
      ],
    };
    const choices = [{ index: 0, delta, finish_reason: "tool_calls" }];
    return new Response(
      "data: " +
        JSON.stringify({ model: body.model, choices }) +
        "\n\ndata: [DONE]\n\n",
      {
        headers: { "Content-Type": "text/event-stream" },
      },
    );
  });
  const frames = await events(await f.send("POST", send, input, stream));
  assert.equal(frames.at(-1).type, "done", JSON.stringify(frames.at(-1)));
  const { assistantMessage, session } = frames.at(-1).result;
  assert.equal(requests.length, 3);
  assert.equal(assistantMessage.content, (first + second).trim() + "查好了。");
  assert.deepEqual(
    assistantMessage.thinking.map(({ text, afterTools }) => [text, afterTools]),
    [
      ["检查计划", 0],
      ["再次确认", 1],
    ],
  );
  const calls = assistantMessage.toolCalls;
  assert.deepEqual(
    calls.map(({ toolName, state, replyOffset }) => [
      toolName,
      state,
      replyOffset,
    ]),
    [
      ["read_plans", "complete", first.trim().length],
      ["read_quit_summary", "complete", (first + second).trim().length],
    ],
  );
  assert.notEqual(calls[0].id, calls[1].id);
  const { messages } = await (await f.send("GET", path(session.id))).json();
  assert.deepEqual(messages[1], assistantMessage);
  const follow = await (
    await f.send("POST", send, {
      ...input,
      sessionId: session.id,
      content: "继续",
    })
  ).json();
  assert.equal(follow.assistantMessage.toolCalls, undefined);
  assert.equal(requests.length, 4);
  const previous = requests.at(-1).messages.find((m) => m.role === "assistant");
  assert.equal(previous.content, assistantMessage.content);
  assert.doesNotMatch(
    JSON.stringify(previous),
    /toolCalls|tool_calls|replyOffset|查看近期计划/,
  );
});

test("late answer after explicit cancellation leaves only an interrupted trace in the existing session", async (t) => {
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers();
  let wait = false;
  const f = await setup(t, async () => {
    if (wait) {
      entered.resolve();
      await release.promise;
    }
    return completion("已回复");
  });
  const request = { ...input, includeContext: false };
  const { session } = await (await f.send("POST", send, request)).json();
  const url = path(session.id);
  const before = await (await f.send("GET", url)).json();
  const requestId = "b".repeat(32);
  wait = true;
  const pending = f.send("POST", send, {
    ...request,
    sessionId: session.id,
    requestId,
  });
  try {
    await entered.promise;
    assert.equal((await f.send("DELETE", send + "/" + requestId)).status, 204);
  } finally {
    release.resolve();
  }
  assert.equal((await pending).status, 499);
  const { runs } = await (await f.send("GET", url + "/trajectory")).json();
  assert.equal(runs.length, 2);
  assert.equal(runs[1].state, "interrupted");
  assert.equal(runs[1].records.at(-1).state, "interrupted");
  assert.deepEqual(await (await f.send("GET", url)).json(), before);
});

test("0044 preserves untraced messages and pages identical timestamps without duplicate turns", async (t) => {
  const f = await fixture(t, {}, 43);
  await f.setup();
  const id = "9".repeat(24);
  const stamp = "2026-10-13T01:00:00.000Z";
  await f.db
    .prepare(
      "INSERT INTO ai_chat_sessions(id,title,created_at,updated_at) VALUES(?,?,?,?)",
    )
    .bind(id, "旧会话", stamp, stamp)
    .run();
  await f.db.batch(
    Array.from({ length: 26 }, (_, i) =>
      f.db
        .prepare(
          "INSERT INTO ai_chat_messages(id,session_id,role,content,created_at) VALUES(?,?,?,?,?)",
        )
        .bind("old" + i, id, i % 2 ? "assistant" : "user", "内容", stamp),
    ),
  );
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0044_ai_chat_trajectories.sql", import.meta.url),
      "utf8",
    ),
  );
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0045_ai_chat_attachments.sql", import.meta.url),
      "utf8",
    ),
  );
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0046_chat_attachment_images.sql", import.meta.url),
      "utf8",
    ),
  );
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0058_chat_proposals.sql", import.meta.url),
      "utf8",
    ),
  );
  const url = path(id) + "/trajectory";
  const first = await (await f.send("GET", url)).json();
  assert.equal(first.runs.length, 12);
  assert.equal(first.runs[0].turn, 2);
  const older = await (
    await f.send("GET", url + "?before=" + encodeURIComponent(first.nextCursor))
  ).json();
  assert.equal(older.nextCursor, null);
  assert.deepEqual(older.runs, [
    { id: "old1", turn: 1, state: "complete", records: [] },
  ]);
  assert.equal(
    (await (await f.send("GET", path(id))).json()).messages.length,
    26,
  );
});

test("disconnecting a streaming client keeps the received prefix but never saves a reply", async (t) => {
  const release = Promise.withResolvers(),
    next = Promise.withResolvers();
  let wait = false;
  const f = await setup(
    t,
    async () => {
      if (!wait) return completion("前一轮");
      return new Response(
        new ReadableStream({
          async start(controller) {
            const encoder = new TextEncoder();
            controller.enqueue(
              encoder.encode(
                'data: {"choices":[{"delta":{"content":"部分文字"}}]}\n\n',
              ),
            );
            await next.promise;
            controller.enqueue(
              encoder.encode(
                'data: {"choices":[{"delta":{"content":"。"}}]}\n\n',
              ),
            );
            await release.promise;
            controller.enqueue(
              encoder.encode(
                'data: {"choices":[{"delta":{"content":"迟到文字"}}]}\n\ndata: [DONE]\n\n',
              ),
            );
            controller.close();
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
    { unsafeDirectSockets: [{ host: "127.0.0.1", port: 0 }] },
  );
  const request = { ...input, includeContext: false };
  const { session } = await (await f.send("POST", send, request)).json();
  wait = true;
  // Use a real HTTP connection so workerd sees the client disconnect.
  const login = await f.send("POST", "/api/login", {
    username: "测试空间",
    password: "test-password-42",
  });
  const response = await fetch(new URL(send, await f.mf.unsafeGetDirectURL()), {
    method: "POST",
    headers: {
      ...stream,
      "Content-Type": "application/json",
      Cookie: login.headers.get("set-cookie").split(";")[0],
    },
    body: JSON.stringify({
      ...request,
      sessionId: session.id,
      requestId: "c".repeat(32),
    }),
  });
  try {
    // Breaking out of chatEvents cancels the response stream. Aborting fetch
    // as well can make iterator cleanup reject with AbortError.
    let prefix = "";
    for await (const frame of chatEvents(response)) {
      if (frame.type === "delta") {
        prefix = frame.text;
        break;
      }
    }
    assert.equal(prefix, "部分文字");
    const url = path(session.id);

    next.resolve();
    for (let i = 0; i < 100; i++) {
      const { runs } = await (await f.send("GET", url + "/trajectory")).json();
      if (runs.length === 2) {
        assert.equal(runs[1].state, "interrupted");
        // workerd can detect the closed socket on the next write.
        assert.match(runs[1].records.at(-1).text, /^部分文字。?$/);
        assert.equal(
          (await (await f.send("GET", url)).json()).messages.length,
          2,
        );
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail("the interrupted prefix was not recorded");
  } finally {
    next.resolve();
    release.resolve();
  }
});
