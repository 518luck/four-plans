import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chatTextTokens } from "../src/agent/context.ts";
import { completion, disableChatTitles } from "./chat-fixture.mjs";
import { applyMigration, fixture, origin } from "./fixture.mjs";

const schedule = "/api/scheduled-tasks/mascot-diary";
const diary = "/api/assistant/diary";
const binding = { providerId: "test", model: "test-model" };

async function diaryFixture(
  t,
  respond = () => "那三块地砖，我还记得呢。",
  handleStructuredLogs,
) {
  const requests = [];
  const chats = [];
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    handleStructuredLogs,
    outboundService: async (request) => {
      const body = await request.json();
      if (body.stream) {
        chats.push(body);
        return completion("这是助手自己的推测。", body);
      }
      requests.push(body);
      const answer = await respond(body);
      return typeof answer === "string" ? completion(answer, body) : answer;
    },
  });
  async function json(method, path, data, status = 200) {
    const response = await f.send(method, path, data);
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function configure(inputTokenLimit, protocol = "openai") {
    await json("PUT", "/api/settings/llm-providers", {
      id: binding.providerId,
      name: "测试模型",
      protocol,
      baseUrl: "https://chat.test/v1",
      defaultModel: binding.model,
      apiKey: "fixture",
      models: [{ id: binding.model, inputTokenLimit }],
    });
    await json("PUT", "/api/assistant/settings", {
      ...binding,
      personality: "playful",
      personalityOverrides: {
        playful: {
          label: "熊猫朋友",
          pauseMinutes: [1, 3],
          smallTalkChance: 0.5,
          voice: "语气像一只小熊。",
          focus: "今天",
          reminder: "提醒",
        },
      },
    });
  }
  return {
    f,
    json,
    requests,
    chats,
    configure,
    state: () => json("GET", schedule),
    run: () => json("POST", schedule + "/run", {}),
    set: (enabled, time) => json("PUT", schedule, { enabled, time }),
    chat: (content, space = "mascot") =>
      json("POST", "/api/chat/send", { ...binding, content, space }),
    tick: async () => {
      const r = await f.mf.dispatchFetch(origin + "/cdn-cgi/local/scheduled");
      assert.equal(r.status, 200, await r.text());
    },
  };
}

for (const [status, body, code, reason] of [
  [401, "Invalid credential fixture", "ai_failed", "http_error"],
  [429, "Rate limit exceeded", "ai_failed", "http_error"],
  [503, "Service unavailable", "ai_failed", "http_error"],
  [200, "Gateway offline", "ai_empty", "invalid_json"],
  [200, "{}", "ai_empty", "empty_reply"],
]) {
  test(`定时日记失败只告警一次并保留原因，HTTP ${status} ${reason}`, async (t) => {
    const warnings = [];
    const { f, configure, set, tick, requests } = await diaryFixture(
      t,
      () => new Response(body, { status }),
      ({ level, message }) => {
        if (level === "warn") warnings.push(message);
      },
    );
    await f.setup();
    await configure();
    await set(true, "08:00");
    await tick();
    await tick();
    assert.equal(requests.length, 1);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /event\W+diary\.generation_failed/);
    assert.match(warnings[0], /date\W+2026-10-13/);
    assert.match(warnings[0], new RegExp("errorCode\\W+" + code));
    assert.match(warnings[0], new RegExp("upstreamStatus\\W+" + status));
    assert.match(warnings[0], new RegExp("reason\\W+" + reason));
    if (reason === "invalid_json")
      assert.match(warnings[0], /causeType\W+SyntaxError/);
    assert.ok(warnings[0].includes(body.replace("fixture", "[REDACTED]")));
    assert.doesNotMatch(warnings[0], /fixture|chat\.test/);
  });
}

test("the draft migration preserves existing entries, their versions and intentional blanks", async (t) => {
  const f = await fixture(t, {}, 35);
  await f.setup();
  await f.db
    .prepare(
      `INSERT INTO mascot_notes(note_key, content, version)
    VALUES ('2026-10-12', '留给昨天', 4), ('2026-10-13', '', 2)`,
    )
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0036_mascot_diary_drafts.sql", import.meta.url),
      "utf8",
    ),
  );
  const response = await f.send("POST", schedule + "/run", {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    enabled: false,
    time: "22:00",
    date: "2026-10-13",
    state: "saved",
  });
  assert.deepEqual((await (await f.send("GET", diary)).json()).note, {
    content: "",
    version: 2,
  });
  const previous = await f.send("GET", diary + "?date=2026-10-12");
  assert.deepEqual((await previous.json()).note, {
    content: "留给昨天",
    version: 4,
  });
});

test("diary scheduling is private, opt-in and limited to one Beijing day even after a time change", async (t) => {
  const { f, json, configure, state, run, tick, set, requests } =
    await diaryFixture(t);
  await json("GET", schedule, undefined, 401);
  await json("PUT", schedule, { enabled: true, time: "12:00" }, 401);
  await json("POST", schedule + "/run", {}, 401);
  await f.setup();
  await configure();
  assert.deepEqual(await state(), {
    enabled: false,
    time: "22:00",
    date: "2026-10-13",
    state: "idle",
  });
  for (const time of ["9:00", "24:00", "09:60", "09:00:00", "", null])
    await json("PUT", schedule, { enabled: true, time }, 400);
  await json("PUT", schedule, { enabled: 1, time: "21:00" }, 400);
  await json("POST", schedule + "/run", { date: "2026-10-11" }, 400);
  await f.now("2026-10-13T14:00:00Z");
  await tick();
  assert.equal(requests.length, 0);
  await set(true, "22:15");
  await f.now("2026-10-13T14:14:59Z");
  await tick();
  assert.equal(requests.length, 0);
  await f.now("2026-10-13T14:15:00Z");
  await tick();
  assert.equal((await state()).state, "ai");
  assert.equal(requests.length, 1);
  assert.equal(
    JSON.parse(requests[0].messages.at(-1).content).距上次聊天的天数,
    null,
  );
  await set(true, "21:00");
  await tick();
  await run();
  assert.equal(requests.length, 1);
  await f.now("2026-10-13T16:00:00Z");
  assert.equal((await state()).state, "idle");
  await tick();
  assert.equal(requests.length, 1);
  await set(true, "00:00");
  await f.now("2026-10-13T16:02:00Z");
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(
    (await state()).state,
    "failed",
    "the model repeated yesterday's note",
  );
  await set(false, "00:00");
  await f.now("2026-10-14T16:01:00Z");
  await tick();
  assert.equal(requests.length, 2);
  assert.equal((await run()).state, "failed");
  assert.equal(requests.length, 3);
});

test("diary task details show recent notes across months, respect edits and omit cleared notes and activity previews", async (t) => {
  const { f, json, configure, run, requests, chat } = await diaryFixture(t);
  const path = schedule + "/entries";
  const entries = () => json("GET", path);
  await json("GET", path, undefined, 401);
  await f.setup();
  await configure();
  await f.now("2026-10-30T10:00:00Z");
  await chat("这一天只有聊天记录");
  assert.deepEqual(await entries(), []);

  await f.now("2026-10-31T15:59:59Z");
  await run();
  const first = {
    date: "2026-10-31",
    source: "ai",
    content: "那三块地砖，我还记得呢。",
  };
  await f.now("2026-10-31T16:00:00Z");
  assert.deepEqual(await entries(), [first]);
  await run();
  assert.equal((await json("GET", diary)).note.content, "");
  assert.deepEqual(await entries(), [first]);
  const content = "改过的日记\n第二行";
  await json("PUT", diary, { version: 0, content });
  assert.deepEqual(await entries(), [
    { date: "2026-11-01", source: "saved", content },
    first,
  ]);
  await json("PUT", diary, { version: 1, content: "　\n" });
  assert.deepEqual(await entries(), [first]);
  assert.equal(requests.length, 2);
});

test("diary uses only recent mascot user messages, tracks breaks and returns, and stays out of memory until saved", async (t) => {
  const answers = [
    "那三块地砖，我还记得呢。",
    "这几天想起了那只橘猫。",
    "今天你和小猫又亲近了一点。",
    "我记住它叫年糕啦。",
  ];
  const { f, json, configure, run, requests, chats, chat } = await diaryFixture(
    t,
    () => answers.shift(),
  );
  await f.setup();
  await disableChatTitles(f);
  await configure();
  await f.now("2026-10-30T15:59:00Z");
  await chat("路边有只橘猫。");
  await f.now("2026-10-30T16:00:00Z");
  await chat("您好");
  await chat("今天它离我只有三块地砖。");
  await f.now("2026-11-01T01:00:00Z");
  await chat("普通聊天的秘密", "chat");
  await json(
    "POST",
    "/api/diary",
    {
      date: "2026-11-01",
      content: "私人日记",
      requestId: "a".repeat(32),
    },
    201,
  );
  const task = await f.create("today", "2026-11-01", "收拾房间");
  await json("PATCH", "/api/tasks/" + task.id, {
    version: task.version,
    done: true,
  });
  assert.equal((await run()).state, "ai");
  const first = requests[0];
  assert.equal(first.model, binding.model);
  assert.equal(first.tools, undefined);
  assert.match(first.messages[0].content, /小熊/);
  assert.match(first.messages[0].content, /性格是「熊猫朋友」/);
  assert.match(first.messages[0].content, /烦心|难过|紧张/);
  assert.match(first.messages.at(-1).content, /三块地砖/);
  assert.doesNotMatch(
    JSON.stringify(first),
    /普通聊天的秘密|私人日记|助手自己的推测|收拾房间/,
  );
  const facts = (i) => JSON.parse(requests[i].messages.at(-1).content);
  assert.equal(facts(0).距上次聊天的天数, 1);
  assert.equal(facts(0).最近连续聊天的天数, 2);
  const day = await json("GET", diary);
  assert.equal(day.generated, true);
  assert.deepEqual(day.note, {
    content: "那三块地砖，我还记得呢。",
    version: 0,
  });
  assert.deepEqual(day.activities, ["完成了「收拾房间」"]);
  assert.deepEqual(await json("GET", diary + "?month=2026-11"), [
    { date: "2026-11-01", preview: day.note.content },
  ]);
  assert.equal(requests.length, 1);
  await f.now("2026-11-03T10:00:00Z");
  await run();
  assert.equal(facts(1).距上次聊天的天数, 3);
  await f.now("2026-11-04T10:00:00Z");
  await chat("小猫主动来蹭我啦。");
  assert.doesNotMatch(chats.at(-1).messages[0].content, /我还记得呢/);
  assert.equal((await run()).state, "ai");
  assert.equal(facts(2).距上次聊天的天数, 0);
  assert.equal(facts(2).这段连续聊天前空了几天, 3);
  assert.equal(facts(2).最近连续聊天的天数, 1);
  assert.match(requests[2].messages.at(-1).content, /主动来蹭我/);
  assert.match((await json("GET", diary)).activities[0], /主动来蹭我/);
  await json("PUT", diary + "?date=2026-11-01", day.note);
  await chat("继续聊");
  assert.match(chats.at(-1).messages[0].content, /我还记得呢/);
  await f.now("2026-11-05T10:00:00Z");
  await chat("它叫年糕");
  await f.now("2026-11-06T10:00:00Z");
  await run();
  assert.equal(facts(3).最近连续聊天的天数, 2);
  assert.equal(facts(3).距上次聊天的天数, 1);
  assert.equal(facts(3).这段连续聊天前空了几天, 3);
});

test("a manual write and a scheduled tick share one model call and cannot replace a user's edit or clearing", async (t) => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { f, json, configure, run, set, tick, requests, state } =
    await diaryFixture(t, async () => {
      started.resolve();
      await release.promise;
      return "迟到的模型便签";
    });
  await f.setup();
  await configure();
  await set(true, "08:00");
  const writing = run();
  try {
    await started.promise;
    assert.equal((await state()).state, "running");
    assert.equal((await json("GET", diary)).note.content, "");
    assert.deepEqual(await json("GET", schedule + "/entries"), []);
    await tick();
    assert.equal(requests.length, 1);
    await json("PUT", diary, { version: 0, content: "自己写的日记" });
  } finally {
    release.resolve();
    await writing;
  }
  assert.equal((await state()).state, "saved");
  assert.equal(
    await f.db.prepare("SELECT content FROM mascot_diary_drafts").first(),
    null,
  );
  assert.deepEqual((await json("GET", diary)).note, {
    version: 1,
    content: "自己写的日记",
  });
  await json("PUT", diary, { version: 1, content: "" });
  await tick();
  assert.equal((await run()).state, "saved");
  assert.deepEqual(await json("GET", diary + "?month=2026-10"), []);
  assert.equal(requests.length, 1);
  await f.now("2026-10-14T10:00:00Z");
  await json("PUT", diary, { version: 0, content: "" });
  await tick();
  assert.equal((await run()).state, "saved");
  assert.equal(requests.length, 1);
});

test("failed attempts record no diary or notification and allow a same-day manual retry", async (t) => {
  const answers = [new Response(null, { status: 503 }), "恢复后写下的便签。"];
  const { f, json, configure, run, requests, chat, state, tick } =
    await diaryFixture(t, () => answers.shift());
  await f.setup();
  await json("PUT", schedule, {
    enabled: true,
    time: "08:00",
    notification: "always",
  });
  await tick();
  assert.equal((await state()).state, "failed");
  assert.equal(requests.length, 0);
  await configure();
  await chat("今天第一次来");
  assert.equal((await run()).state, "failed");
  await tick();
  assert.equal(requests.length, 1);
  const empty = await json("GET", diary);
  assert.deepEqual(empty.note, { version: 0, content: "" });
  assert.deepEqual(empty.activities, []);
  assert.deepEqual(await json("GET", diary + "?month=2026-10"), []);
  assert.deepEqual(await json("GET", schedule + "/entries"), []);
  assert.deepEqual(
    await json("POST", "/api/scheduled-tasks/notifications", {}),
    [],
  );
  assert.equal(
    await f.db.prepare("SELECT 1 FROM mascot_diary_drafts").first(),
    null,
  );
  assert.equal((await run()).state, "ai");
  assert.equal((await json("GET", diary)).note.content, "恢复后写下的便签。");
  await run();
  assert.equal(requests.length, 2);
});

test("an interrupted run creates no diary and becomes manually retryable after one minute", async (t) => {
  const { f, configure, json, run, requests, state, tick, set } =
    await diaryFixture(t);
  await f.setup();
  await configure();
  await set(true, "08:00");
  await f.db
    .prepare(
      "INSERT INTO settings(key, value, updated_at) VALUES ('mascot_diary_run', 'running', '2026-10-13T01:00:00.000Z')",
    )
    .run();
  await f.now("2026-10-13T01:00:59Z");
  assert.equal((await run()).state, "running");
  await f.now("2026-10-13T01:01:00Z");
  await tick();
  assert.equal((await state()).state, "failed");
  assert.equal(requests.length, 0);
  assert.deepEqual(await json("GET", schedule + "/entries"), []);
  await json(
    "PUT",
    schedule,
    {
      enabled: true,
      time: "20:00",
      rule: { repeat: "once", date: "2026-10-13" },
    },
    400,
  );
  assert.equal((await run()).state, "ai");
  assert.equal(requests.length, 1);
});

test("old fallback drafts never reach diary reads, prompts or notices and do not block generation", async (t) => {
  const { f, configure, json, run, requests, state } = await diaryFixture(
    t,
    () => "恢复后写下的便签。",
  );
  await f.setup();
  await configure();
  await f.db
    .prepare(
      `INSERT INTO mascot_diary_drafts(date,content,source,quiet,notify)
     VALUES ('2026-10-12','昨天的备用问候','fallback',0,1),
            ('2026-10-13','今天的备用问候','fallback',0,1)`,
    )
    .run();
  assert.equal((await state()).state, "idle");
  assert.equal((await json("GET", diary)).note.content, "");
  assert.deepEqual(await json("GET", diary + "?month=2026-10"), []);
  assert.deepEqual(await json("GET", schedule + "/entries"), []);
  assert.deepEqual(
    await json("POST", "/api/scheduled-tasks/notifications", {}),
    [],
  );
  assert.equal((await run()).state, "ai");
  assert.deepEqual(JSON.parse(requests[0].messages.at(-1).content).旧便签, []);
  assert.equal((await json("GET", diary)).note.content, "恢复后写下的便签。");
});

test("当天开始多云对话后，日记墙、任务详情和通知都隐藏未聊天的便签", async (t) => {
  const { f, configure, json, chat, tick, run, requests } =
    await diaryFixture(t);
  await f.setup();
  await disableChatTitles(f);
  await configure();
  await json("PUT", schedule, {
    enabled: true,
    time: "08:00",
    notification: "always",
  });
  await tick();
  const entries = () => json("GET", schedule + "/entries");
  assert.equal((await entries()).length, 1);
  await chat("普通聊天不影响便签", "chat");
  assert.equal((await json("GET", diary)).generated, true);
  await f.now("2026-10-13T15:59:59Z");
  await chat("今天第一次找多云聊天");
  assert.equal((await json("GET", diary)).note.content, "");
  assert.deepEqual(await json("GET", diary + "?month=2026-10"), []);
  assert.deepEqual(await entries(), []);
  assert.deepEqual(
    await json("POST", "/api/scheduled-tasks/notifications", {}),
    [],
  );
  assert.equal((await run()).state, "ai");
  assert.equal(requests.length, 1);
});

test("模型停在中间步骤时不写日记，完整回复可以在当天重试成功", async (t) => {
  const warnings = [];
  let reason;
  const { f, configure, json, run } = await diaryFixture(
    t,
    () =>
      Response.json({
        stop_reason: reason,
        content: [{ type: "text", text: "模型返回的文本" }],
      }),
    ({ level, message }) => {
      if (level === "warn") warnings.push(message);
    },
  );
  await f.setup();
  await configure(undefined, "anthropic");
  for (reason of [
    "model_context_window_exceeded",
    "pause_turn",
    "refusal",
    "tool_use",
    "max_tokens",
  ]) {
    assert.equal((await run()).state, "failed", reason);
    assert.deepEqual(await json("GET", schedule + "/entries"), []);
    assert.equal(warnings.length, 1);
    const [warning] = warnings.splice(0);
    assert.match(warning, /incomplete_reply/);
    assert.ok(warning.includes(reason));
    assert.doesNotMatch(warning, /模型返回的文本/);
  }
  reason = "end_turn";
  assert.equal((await run()).state, "ai");
  assert.equal((await json("GET", diary)).note.content, "模型返回的文本");
});

for (const protocol of ["openai", "anthropic"]) {
  test(`${protocol} 停止原因缺失时也不能把工具调用前的文字写成日记`, async (t) => {
    const warnings = [];
    const text = "我先查一查";
    const input = { title: "私密计划" };
    const call = {
      id: "call_1",
      type: "function",
      function: { name: "lookup", arguments: JSON.stringify(input) },
    };
    const final = "今天的便签。";
    const replies =
      protocol === "openai"
        ? [
            { choices: [{ message: { content: text, tool_calls: [call] } }] },
            { choices: [{ message: { content: final, tool_calls: [] } }] },
          ]
        : [
            {
              content: [
                { type: "text", text },
                { type: "tool_use", id: "tool_1", name: "lookup", input },
              ],
            },
            { content: [{ type: "text", text: final }] },
          ];
    const { f, configure, run, json } = await diaryFixture(
      t,
      () => Response.json(replies.shift()),
      ({ level, message }) => {
        if (level === "warn") warnings.push(message);
      },
    );
    await f.setup();
    await configure(undefined, protocol);
    assert.equal((await run()).state, "failed");
    assert.deepEqual(await json("GET", schedule + "/entries"), []);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /incomplete_reply/);
    assert.doesNotMatch(warnings[0], /我先查一查|私密计划/);
    assert.equal((await run()).state, "ai");
    assert.equal((await json("GET", diary)).note.content, final);
  });
}

test("blank, truncated and oversized results create no draft and never expose cleared notes", async (t) => {
  const answers = [
    "这句会被清空。",
    "  ",
    "太长了".repeat(60),
    Response.json({
      choices: [
        { finish_reason: "length", message: { content: "只返回了半句" } },
      ],
    }),
    Response.json({
      choices: [
        { finish_reason: "tool_calls", message: { content: "我先查一查" } },
      ],
    }),
  ];
  const { f, configure, run, json, requests } = await diaryFixture(t, () =>
    answers.shift(),
  );
  await f.setup();
  await configure();
  assert.equal((await run()).state, "ai");
  await json("PUT", diary, { version: 0, content: "" });
  for (const date of ["2026-10-14", "2026-10-15", "2026-10-16", "2026-10-17"]) {
    await f.now(date + "T02:00:00Z");
    assert.equal((await run()).state, "failed");
    const day = await json("GET", diary);
    assert.equal(day.note.content, "");
    assert.doesNotMatch(JSON.stringify(requests.at(-1)), /这句会被清空/);
    assert.equal(day.generated, undefined);
  }
  assert.equal(requests.length, 5);
});

test("a short input budget keeps the newest message and still rejects repeated notes", async (t) => {
  const { f, configure, run, requests, chat, json } = await diaryFixture(t);
  await f.setup();
  await configure();
  await chat("两周以前的事情");
  await f.now("2026-10-27T10:00:00Z");
  await configure(800);
  assert.equal((await run()).state, "ai");
  const yesterday = (await json("GET", diary)).note.content;
  assert.doesNotMatch(JSON.stringify(requests[0]), /两周以前/);
  assert.equal(
    JSON.parse(requests[0].messages.at(-1).content).距上次聊天的天数,
    14,
  );
  await f.now("2026-10-28T10:00:00Z");
  await configure();
  for (let i = 0; i < 4; i++) await chat('旧消息"\n'.repeat(90));
  await chat("最新的原话，明天要上台，我有点紧张。");
  await configure(800);
  const today = await run();
  const [system, user] = requests[1].messages;
  assert.match(user.content, /最新的原话/);
  assert.ok(chatTextTokens(system.content, user.content) <= 800);
  assert.deepEqual(JSON.parse(user.content).旧便签, []);
  assert.equal(today.state, "failed");
  assert.notEqual((await json("GET", diary)).note.content, yesterday);
  await f.now("2026-10-29T10:00:00Z");
  await configure(40);
  assert.equal((await run()).state, "failed");
  assert.equal(requests.length, 2);
});

test("多云日记按运行时的日记默认模型生成，任务单独绑定优先", async (t) => {
  const { f, configure, json, run, set, state, requests } = await diaryFixture(
    t,
    (body) => `写于 ${body.model}`,
  );
  await f.setup();
  await configure();
  await set(false, "22:00");
  const settings = "/api/assistant/settings";
  await json("PUT", settings, {
    featureModels: { diary: { ...binding, model: "gpt-5" } },
  });
  assert.equal((await state()).model, undefined);
  assert.equal((await run()).state, "ai");
  assert.equal(requests[0].model, "gpt-5");
  assert.equal(requests[0].reasoning_effort, "minimal");

  await f.now("2026-10-14T02:00:00Z");
  await json("PUT", schedule, {
    enabled: false,
    time: "22:00",
    ...binding,
    model: "gpt-5.4",
  });
  assert.equal((await run()).state, "ai");
  assert.equal(requests[1].model, "gpt-5.4");

  await f.now("2026-10-15T02:00:00Z");
  await set(false, "22:00");
  await json("PUT", settings, { featureModels: {} });
  assert.equal((await run()).state, "ai");
  assert.equal(requests[2].model, binding.model);
});

test("diary editor saves the shared task fields and uses them for automatic and manual notes", async (t) => {
  const { f, configure, json, tick, run, state, chat, requests } =
    await diaryFixture(t, () => "今天的小事，值得记一笔。");
  await f.setup();
  await configure();
  const tasks = "/api/scheduled-tasks";
  const notices = () => json("POST", tasks + "/notifications", {});
  const settings = {
    enabled: false,
    time: "09:15",
    rule: { repeat: "weekly", weekdays: [3, 5] },
    name: "每周随笔",
    prompt: "只写我今天说的开心事。",
    notification: "important",
    todayOnly: true,
    providerId: binding.providerId,
    model: "gpt-5.4",
    reasoningEffort: "high",
  };
  const saved = await json("PUT", schedule, settings);
  assert.deepEqual(saved, { ...settings, date: "2026-10-13", state: "idle" });
  assert.deepEqual((await json("GET", tasks)).diary, saved);
  for (const invalid of [
    { rule: { repeat: "weekly", weekdays: [] } },
    { rule: { repeat: "monthly", day: 0 } },
    { rule: { repeat: "once", date: "2026-10-12" } },
    { name: "a".repeat(81) },
    { prompt: " " },
    { prompt: "字".repeat(4001) },
    { notification: "wrong" },
    { todayOnly: "1" },
    { providerId: "missing" },
    { reasoningEffort: "wrong" },
  ])
    await json("PUT", schedule, { ...settings, ...invalid }, 400);
  assert.deepEqual(await state(), saved);
  await chat("不带入明天的内容");
  await f.now("2026-10-13T03:00:00Z");
  await json("PATCH", schedule, { enabled: true });
  await tick();
  assert.equal(requests.length, 0);
  await f.now("2026-10-14T01:14:59Z");
  await chat("看到了彩虹");
  await tick();
  assert.equal(requests.length, 0);
  await f.now("2026-10-14T01:16:00Z");
  await tick();
  await tick();
  assert.equal(requests.length, 1);
  const first = requests[0];
  assert.equal(first.model, settings.model);
  assert.equal(first.reasoning_effort, "high");
  assert.equal(
    JSON.parse(first.messages.at(-1).content).写作要求,
    settings.prompt,
  );
  assert.match(JSON.stringify(first), /看到了彩虹/);
  assert.doesNotMatch(JSON.stringify(first), /不带入明天的内容/);
  assert.equal(
    (await json("GET", "/api/assistant/settings")).model,
    binding.model,
  );
  assert.deepEqual(await notices(), [
    {
      taskId: "mascot-diary",
      name: settings.name,
      status: "succeeded",
      preview: "今天的小事，值得记一笔。",
    },
  ]);
  assert.deepEqual(await notices(), []);
  await json("PATCH", schedule, { enabled: false });
  await f.now("2026-10-16T03:00:00Z");
  await tick();
  assert.equal(requests.length, 1);
  await run();
  assert.equal(requests[1].model, settings.model);
  const quietDay = JSON.parse(requests[1].messages.at(-1).content);
  assert.deepEqual(quietDay.旧便签, []);
  assert.deepEqual(quietDay.用户原话从新到旧, []);
  assert.equal(quietDay.距上次聊天的天数, null);
  assert.deepEqual(await notices(), []);
  assert.equal((await state()).enabled, false);
  assert.equal((await state()).prompt, settings.prompt);
});

test("diary once and monthly schedules use Beijing dates and do not notify for a cleared note", async (t) => {
  let i = 0;
  const { f, json, tick, state, configure } = await diaryFixture(
    t,
    () => "第 " + ++i + " 篇便签。",
  );
  await f.now("2026-11-03T01:00:00Z");
  await f.setup();
  const save = (rule) =>
    json("PUT", schedule, {
      enabled: true,
      time: "20:00",
      rule,
      name: "晚安",
      prompt: "写晚安便签",
      notification: "always",
    });
  await configure();
  await save({ repeat: "once", date: "2026-11-04" });
  await f.now("2026-11-03T13:00:00Z");
  await tick();
  assert.equal((await state()).state, "idle");
  await f.now("2026-11-04T13:00:00Z");
  await tick();
  assert.equal((await state()).state, "ai");
  await json("PUT", diary, { content: "", version: 0 });
  assert.deepEqual(
    await json("POST", "/api/scheduled-tasks/notifications", {}),
    [],
  );
  await f.now("2026-11-05T13:00:00Z");
  await tick();
  assert.equal((await state()).state, "idle");
  await save({ repeat: "monthly", day: 31 });
  await f.now("2026-11-29T13:00:00Z");
  await tick();
  assert.equal((await state()).state, "idle");
  await f.now("2026-11-30T13:00:00Z");
  await tick();
  assert.equal((await state()).state, "ai");
  assert.equal(
    (await json("POST", "/api/scheduled-tasks/notifications", {})).length,
    1,
  );
});

test("adding diary notifications preserves existing drafts and daily times without sending old notices", async (t) => {
  const f = await fixture(t, {}, 41);
  await f.setup();
  const config = { enabled: true, time: "12:34" };
  await f.db
    .prepare(
      "INSERT INTO settings(key,value,updated_at) VALUES ('mascot_diary_schedule',?,?)",
    )
    .bind(JSON.stringify(config), "2026-10-12")
    .run();
  await f.db
    .prepare(
      "INSERT INTO mascot_diary_drafts(date,content,source,quiet) VALUES ('2026-10-12','之前的日记','ai',0)",
    )
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL(
        "../migrations/0042_mascot_diary_notifications.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const get = async (method, path, body) => {
    const r = await f.send(method, path, body);
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  assert.deepEqual(await get("GET", schedule), {
    ...config,
    state: "idle",
    date: "2026-10-13",
  });
  assert.deepEqual(await get("GET", schedule + "/entries"), [
    { date: "2026-10-12", content: "之前的日记", source: "ai" },
  ]);
  assert.deepEqual(
    await get("POST", "/api/scheduled-tasks/notifications", {}),
    [],
  );
});
