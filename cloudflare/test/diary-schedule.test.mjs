import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chatTextTokens } from "../src/agent/context.ts";
import { completion } from "./chat-fixture.mjs";
import { applyMigration, fixture, origin } from "./fixture.mjs";

const schedule = "/api/scheduled-tasks/mascot-diary";
const diary = "/api/assistant/diary";
const binding = { providerId: "test", model: "test-model" };

async function diaryFixture(t, respond = () => "那三块地砖，我还记得呢。") {
  const requests = [];
  const chats = [];
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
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
  async function configure(inputTokenLimit) {
    await json("PUT", "/api/settings/llm-providers", {
      id: binding.providerId,
      name: "测试模型",
      protocol: "openai",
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
          pauseMinutes: [1, 3],
          smallTalkChance: 0.5,
          voice: "语气像一只小熊。",
          welcome: "嗨",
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
    "fallback",
    "the model repeated yesterday's note",
  );
  await set(false, "00:00");
  await f.now("2026-10-14T16:01:00Z");
  await tick();
  assert.equal(requests.length, 2);
  assert.equal((await run()).state, "fallback");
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
  const fallback = (await json("GET", diary)).note.content;
  assert.deepEqual(await entries(), [
    { date: "2026-11-01", source: "fallback", content: fallback },
    first,
  ]);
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
  const { f, json, configure, run, requests, chats, chat } =
    await diaryFixture(t);
  await f.setup();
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
  assert.match(first.messages[0].content, /俏皮/);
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
  await run();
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

test("fallbacks need no configured provider, survive failures, and yield to a conversation later that day", async (t) => {
  const { f, json, configure, run, requests, chat } = await diaryFixture(
    t,
    () => new Response(null, { status: 503 }),
  );
  await f.setup();
  assert.equal((await run()).state, "fallback");
  assert.equal(requests.length, 0);
  assert.ok((await json("GET", diary)).note.content);
  await configure();
  await chat("今天第一次来");
  assert.deepEqual((await json("GET", diary)).note, {
    version: 0,
    content: "- 聊了「今天第一次来」",
  });
  await f.now("2026-10-14T10:00:00Z");
  assert.equal((await run()).state, "fallback");
  const first = (await json("GET", diary)).note.content;
  assert.ok(first);
  await run();
  assert.equal(requests.length, 1);
  assert.equal((await json("GET", diary)).note.content, first);
  await chat("今天也来了");
  await run();
  assert.equal(requests.length, 1);
  assert.deepEqual((await json("GET", diary + "?month=2026-10"))[0], {
    date: "2026-10-14",
    preview: "- 聊了「今天也来了」",
  });
});

test("blank and oversized results leave a short note without retrying or exposing a cleared draft", async (t) => {
  const answers = ["这句会被清空。", "  ", "太长了".repeat(60)];
  const { f, configure, run, json, requests } = await diaryFixture(t, () =>
    answers.shift(),
  );
  await f.setup();
  await configure();
  assert.equal((await run()).state, "ai");
  await json("PUT", diary, { version: 0, content: "" });
  for (const date of ["2026-10-14", "2026-10-15"]) {
    await f.now(date + "T02:00:00Z");
    assert.equal((await run()).state, "fallback");
    const day = await json("GET", diary);
    assert.ok(day.note.content.length > 0 && day.note.content.length <= 100);
    assert.doesNotMatch(JSON.stringify(requests.at(-1)), /这句会被清空/);
    assert.equal((await run()).state, "fallback");
  }
  assert.equal(requests.length, 3);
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
  assert.equal(today.state, "fallback");
  assert.notEqual((await json("GET", diary)).note.content, yesterday);
  await f.now("2026-10-29T10:00:00Z");
  await configure(40);
  assert.equal((await run()).state, "fallback");
  assert.equal(requests.length, 2);
});
