import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultPersonality,
  personalityTuning,
} from "../../shared/mascotPersonalities.mts";
import { completion, disableChatTitles } from "./chat-fixture.mjs";
import { chatTextTokens } from "../src/agent/context.ts";
import { fixture } from "./fixture.mjs";

const settingsPath = "/api/assistant/settings";
const chatPath = "/api/chat/send";
const providersPath = "/api/settings/llm-providers";
const question = { content: "聊聊我的计划" };
const unbound = { providerId: "", model: "", personality: "easygoing" };

async function json(f, method, path, body, status = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

async function addProvider(f, protocol, apiKey = "fixture-api-key") {
  const { provider } = await json(f, "PUT", providersPath, {
    id: protocol,
    name: protocol,
    protocol,
    apiKey,
    baseUrl: "https://" + protocol + ".local.test",
    defaultModel: "fixture-model",
  });
  return provider;
}

test("streaming chat decodes fragmented provider events and forwards only visible text", async (t) => {
  let wire;
  const f = await fixture(t, {
    outboundService: async (request) => {
      assert.equal((await request.json()).stream, true);
      const encoder = new TextEncoder();
      const bytes = encoder.encode(wire);
      // Split in the middle of a Chinese character as well as an SSE field.
      const split =
        encoder.encode(wire.slice(0, wire.indexOf("你好"))).length + 1;
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const chunk of [
              bytes.slice(0, 2),
              bytes.slice(2, split),
              bytes.slice(split),
            ]) {
              controller.enqueue(chunk);
            }
            controller.close();
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await f.setup();
  await disableChatTitles(f);

  const send = async (protocol, events) => {
    wire = events;
    return f.send(
      "POST",
      chatPath,
      {
        ...question,
        providerId: protocol,
        model: "fixture-model",
        includeContext: false,
      },
      { Accept: "application/x-ndjson" },
    );
  };
  const openai =
    [
      ": keep-alive",
      'data: {"choices":[{"delta":{"reasoning_content":"内部思考"}}]}',
      'data: {"choices":[\r\ndata: {"delta":{"content":"你好"}}]}',
      'data: {"choices":[{"delta":{"content":"！"}}]}',
      "data: [DONE]",
    ].join("\r\n\r\n") + "\r\n\r\n";
  const anthropic =
    [
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":10,"output_tokens":1,"cache_read_input_tokens":80,"cache_creation_input_tokens":6}}}',
      'event: ping\ndata: {"type":"ping"}',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"内部思考"}}',
      'event: content_block_start\ndata: {"type":"content_block_start","content_block":{"type":"text","text":"你好"}}',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"！"}}',
      'event: message_delta\ndata: {"type":"message_delta","usage":{"input_tokens":null,"output_tokens":4}}',
      'event: message_stop\ndata: {"type":"message_stop"}',
    ].join("\n\n") + "\n\n";
  for (const [protocol, events] of [
    ["openai", openai],
    ["anthropic", anthropic],
  ]) {
    await addProvider(f, protocol);
    const response = await send(protocol, events);
    assert.equal(response.status, 200);
    const frames = (await response.text())
      .trimEnd()
      .split("\n")
      .map(JSON.parse);
    assert.deepEqual(frames.slice(0, -1), [
      { type: "delta", text: "你好" },
      { type: "delta", text: "！" },
    ]);
    assert.equal(frames.at(-1).type, "done", protocol);
    assert.equal(frames.at(-1).result.assistantMessage.content, "你好！");
    const { timing, ...counts } = frames.at(-1).result.assistantMessage.usage;
    assert.ok(timing.firstTextMs >= 0 && timing.firstTextMs <= timing.elapsedMs);
    if (protocol === "anthropic")
      assert.deepEqual(counts, {
        contextTokens: 100,
        estimated: false,
        turn: {
          input: 10,
          output: 4,
          cacheRead: 80,
          cacheWrite: 6,
          totalTokens: 100,
        },
      });
  }

  for (const ending of [
    "",
    'event: error\ndata: {"type":"error","error":{"message":"上游内部信息"}}\n\n',
    "event: content_block_delta\ndata: {broken\n\n",
  ]) {
    const response = await send(
      "anthropic",
      anthropic.slice(0, anthropic.indexOf("event: message_stop")) + ending,
    );
    const frames = (await response.text())
      .trimEnd()
      .split("\n")
      .map(JSON.parse);
    assert.deepEqual(
      frames.map(({ type }) => type),
      ["delta", "delta", "error"],
    );
    assert.equal(frames.at(-1).code, "ai_failed");
  }
});

test("chat preferences require login and the mascot role can be saved without a binding", async (t) => {
  const f = await fixture(t);
  await json(f, "GET", settingsPath, undefined, 401);
  await json(f, "PUT", settingsPath, unbound, 401);

  await f.setup();
  assert.deepEqual(await json(f, "GET", settingsPath), unbound);

  for (const mascotPersona of [
    "strict_coach",
    "warm_cheer",
    "general",
    "quit_coach",
  ]) {
    const settings = { ...unbound, mascotPersona };
    assert.deepEqual(await json(f, "PUT", settingsPath, settings), settings);
    assert.deepEqual(await json(f, "GET", settingsPath), settings);
  }
  await json(f, "PUT", settingsPath, { mascotPersona: "" });
  const value = await f.db
    .prepare("SELECT value FROM settings WHERE key = 'mascot_chat_settings'")
    .first("value");
  assert.deepEqual(JSON.parse(value), unbound);

  for (const settings of [
    { ...unbound, persona: "general" },
    { ...unbound, mascotPersona: "toString" },
    { ...unbound, providerId: "openai" },
    { ...unbound, model: "fixture-model" },
    { ...unbound, providerId: "missing", model: "fixture-model" },
  ]) {
    await json(f, "PUT", settingsPath, settings, 400);
  }
  await addProvider(f, "openai", "");
  const binding = { ...unbound, providerId: "openai", model: "fixture-model" };
  await json(f, "PUT", settingsPath, binding, 400);
  await addProvider(f, "openai");
  await json(
    f,
    "PUT",
    settingsPath,
    { ...binding, model: "invalid model" },
    400,
  );
  await json(f, "PUT", settingsPath, binding);
  await json(f, "DELETE", providersPath + "/openai");
  const missingKey = await json(f, "POST", chatPath, question, 400);
  assert.match(missingKey.error, /API Key/);
});

test("independent assistant settings updates preserve fields saved elsewhere", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await addProvider(f, "openai");
  const binding = { providerId: "openai", model: "fixture-model" };
  await json(f, "PUT", settingsPath, binding);
  await json(f, "PUT", settingsPath, { personality: "chatty" });
  const preferences = { ...binding, personality: "chatty" };
  assert.deepEqual(
    await json(f, "PUT", settingsPath, { mascotPersona: "warm_cheer" }),
    { ...preferences, mascotPersona: "warm_cheer" },
  );
  assert.deepEqual(
    await json(f, "PUT", settingsPath, { mascotPersona: "" }),
    preferences,
  );
  assert.deepEqual(await json(f, "GET", settingsPath), preferences);
});

test("单项恢复和全部重置都保留模型和角色，下一轮回复使用默认口吻", async (t) => {
  let system;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      system = body.messages[0].content;
      return completion("好。", body);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  await addProvider(f, "openai");
  const other = {
    providerId: "openai",
    model: "fixture-model",
    mascotPersona: "warm_cheer",
  };
  const chatty = { ...personalityTuning("chatty"), voice: "多聊聊电影。" };
  const quiet = { ...personalityTuning("quiet"), voice: "只说短句。" };
  await json(f, "PUT", settingsPath, {
    ...other,
    personality: "chatty",
    personalityOverrides: { chatty, quiet },
  });
  await json(f, "PUT", settingsPath, { personalityOverrides: { quiet } });
  assert.deepEqual(await json(f, "GET", settingsPath), {
    ...other,
    personality: "chatty",
    personalityOverrides: { quiet },
  });
  await json(f, "POST", chatPath, { ...question, space: "mascot" });
  assert.ok(system.includes(personalityTuning("chatty").voice));
  assert.ok(!system.includes(chatty.voice));

  const reset = { personality: defaultPersonality, personalityOverrides: {} };
  await json(f, "PUT", settingsPath, reset);
  assert.deepEqual(await json(f, "GET", settingsPath), { ...other, ...reset });
  await json(f, "POST", chatPath, { ...question, space: "mascot" });
  assert.ok(system.includes(personalityTuning(defaultPersonality).voice));
});

function anthropicReply(model, tools) {
  const blocks = tools.length
    ? tools.map((name, index) => ({
        type: "tool_use",
        id: `call_${index}`,
        name,
        input: {},
      }))
    : [{ type: "text", text: "现在先缓一缓。" }];
  const events = [
    {
      type: "message_start",
      message: {
        id: "reply",
        model,
        usage: { input_tokens: 1, output_tokens: 0 },
      },
    },
    ...blocks.flatMap((content_block, index) => [
      { type: "content_block_start", index, content_block },
      { type: "content_block_stop", index },
    ]),
    {
      type: "message_delta",
      delta: { stop_reason: tools.length ? "tool_use" : "end_turn" },
    },
    { type: "message_stop" },
  ];
  return new Response(
    events
      .map(
        (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
      )
      .join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

test("both provider protocols only receive the relevant plan and quit data after tool calls", async (t) => {
  const requests = [];
  const tools = ["read_plans", "read_quit_summary"];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push({
        url: new URL(request.url),
        headers: request.headers,
        body,
      });
      const calls = requests.length === 1 ? tools : [];
      return new URL(request.url).pathname.endsWith("/messages")
        ? anthropicReply(body.model, calls)
        : completion("今天已经完成了一项。", body, calls, {
            prompt_tokens: calls.length ? 100 : 300,
            prompt_tokens_details: { cached_tokens: calls.length ? 0 : 100 },
            completion_tokens: calls.length ? 3 : 12,
          });
    },
  });
  await f.setup();
  await disableChatTitles(f);
  await f.create("today", "2026-10-13", "最重要的汇报", 5);
  const done = await f.create("three", "2026-10-14", "完成了的复盘");
  const deleted = await f.create("today", "2026-10-13", "已删除任务");
  await f.create("today", "2026-10-12", "昨天的任务");
  await f.create("three", "2026-10-16", "三天范围以外");
  await f.db.batch([
    f.db.prepare("UPDATE tasks SET done = 1 WHERE id = ?").bind(done.id),
    f.db
      .prepare("UPDATE tasks SET deleted_at = updated_at WHERE id = ?")
      .bind(deleted.id),
  ]);
  await json(f, "PUT", "/api/quit/profile", {
    startedAt: "2026-10-10T00:00:00Z",
    cigarettesPerDay: 20,
    cigarettesPerPack: 20,
    pricePerPack: 24,
  });
  await json(
    f,
    "POST",
    "/api/quit/events",
    {
      kind: "craving",
      triggerTag: "饭后",
      notes: "上下文不应包含事件笔记",
      occurredAt: "2026-10-13T00:00:00Z",
    },
    201,
  );

  for (const [protocol, persona, reply] of [
    ["openai", "strict_coach", "今天已经完成了一项。"],
    ["anthropic", "quit_coach", "现在先缓一缓。"],
  ]) {
    await addProvider(f, protocol);
    await json(f, "PUT", settingsPath, {
      providerId: protocol,
      model: "fixture-model",
    });
    const response = await json(f, "POST", chatPath, {
      ...question,
      persona,
      providerId: protocol,
      model: "fixture-model",
    });
    assert.equal(requests.length, 2);
    const [{ url, headers, body }, { body: followUp }] = requests.splice(0);
    assert.equal(response.assistantMessage.content, reply);
    if (protocol === "openai") {
      assert.deepEqual(body.stream_options, { include_usage: true });
      const { timing, ...counts } = response.assistantMessage.usage;
      assert.equal(timing.firstTextMs, undefined);
      assert.ok(timing.elapsedMs >= 0);
      assert.deepEqual(counts, {
        contextTokens: 312,
        estimated: false,
        turn: {
          input: 300,
          output: 15,
          cacheRead: 100,
          cacheWrite: 0,
          totalTokens: 415,
        },
      });
    }
    assert.equal(response.session.persona, persona);
    assert.equal(body.model, "fixture-model");
    const system =
      protocol === "openai" ? body.messages[0].content : body.system[0].text;
    assert.deepEqual(
      body.tools.map((tool) => (tool.function ?? tool).name),
      ["load_skill", ...tools],
    );
    assert.doesNotMatch(
      JSON.stringify(body),
      /最重要的汇报|完成了的复盘|本轮无烟：|饭后/,
    );
    const results =
      protocol === "openai"
        ? followUp.messages
            .filter(({ role }) => role === "tool")
            .map(({ content }) => content)
        : followUp.messages.at(-1).content.map((block) => block.content);
    assert.equal(results.length, 2);
    const [plans, quit] = results;
    assert.match(plans, /未完成 · "最重要的汇报"/);
    assert.match(plans, /已完成 · "完成了的复盘"/);
    assert.doesNotMatch(
      JSON.stringify(followUp),
      /已删除任务|昨天的任务|三天范围以外|事件笔记/,
    );
    assert.ok(quit.includes("3 天 1 小时，约少抽 61 支，省下 73.0 元"));
    assert.match(quit, /"饭后"（1 次）/);
    if (protocol === "openai") {
      assert.equal(url.pathname, "/v1/chat/completions");
      assert.equal(headers.get("authorization"), "Bearer fixture-api-key");
      assert.equal(body.messages[0].role, "system");
      assert.match(system, /励志监督者/);
      assert.deepEqual(body.messages.slice(1), [{ role: "user", ...question }]);
    } else {
      assert.equal(url.pathname, "/v1/messages");
      assert.equal(url.searchParams.get("beta"), "true");
      assert.equal(headers.get("x-api-key"), "fixture-api-key");
      assert.match(system, /戒烟监督者/);
      assert.deepEqual(body.messages, [{ role: "user", ...question }]);
    }
  }
});

test("chat projects the same tasks as the board and generates today's recurring tasks on first read", async (t) => {
  let plans;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      const last = body.messages.at(-1);
      if (last.role === "user" && last.content === question.content)
        return completion("", body, ["read_plans"]);
      if (last.role === "tool") plans = last.content;
      return completion("回复", body);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  await addProvider(f, "openai");
  await json(f, "PUT", settingsPath, {
    providerId: "openai",
    model: "fixture-model",
  });
  await f.create("week", "2026-10-12", "周目标收尾");
  await f.create("three", "2026-10-14", "三天任务收尾");
  await f.create("three", "2026-10-15", "近期任务");
  await f.create("today", "2026-10-18", "后天寄出样品");
  await f.create("today", "2026-10-19", "下周提交");
  const extended = await f.create("three", "2026-10-12", "延长的三天计划");
  await json(f, "PATCH", `/api/tasks/${extended.id}`, {
    version: extended.version,
    deadline: "2026-10-17",
  });
  await json(
    f,
    "POST",
    "/api/recurring",
    {
      title: "每日步行",
      start: "2026-10-16",
      end: "2026-10-19",
    },
    201,
  );

  await f.now("2026-10-16T01:00:00Z");
  const occurrences = () =>
    f.db.prepare("SELECT COUNT(*) AS n FROM recurring_occurrences").first("n");
  await json(f, "POST", chatPath, { content: "你好" });
  assert.equal(await occurrences(), 0);
  await json(f, "POST", chatPath, question);
  assert.equal(await occurrences(), 1);
  const { buckets } = await f.board("2026-10-16");
  assert.deepEqual(
    buckets.today.map(({ title }) => title).sort(),
    ["三天任务收尾", "每日步行"],
  );
  assert.deepEqual(buckets.three.map(({ title }) => title).sort(), [
    "后天寄出样品",
    "周目标收尾",
    "延长的三天计划",
    "近期任务",
  ]);
  assert.deepEqual(buckets.week, []);
  assert.ok(!plans.includes("下周提交"));
  for (const [bucket, label] of [
    ["today", "今日"],
    ["three", "三天"],
  ]) {
    for (const { title } of buckets[bucket]) {
      assert.ok(plans.includes(`- ${label} · 未完成 · "${title}"`), title);
    }
  }

  await f.create("today", "2026-10-16", "昨日普通任务");
  await f.create("today", "2026-10-17", "今日普通任务");
  await f.now("2026-10-17T07:30:00+08:00");
  await json(f, "POST", chatPath, question);
  assert.match(plans, /今日 · 未完成 · "今日普通任务"/);
  assert.doesNotMatch(plans, /昨日普通任务/);
  assert.equal(plans.match(/今日 · 未完成 · "每日步行"/g)?.length, 1);
});

const smallTalkPath = "/api/assistant/small-talk";

test("登录问候只参考近七天可见的多云正文和便签，草稿预览、清空和无日记也走模型", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(JSON.parse(body.messages[1].content));
      return completion(`生成的第 ${calls.length} 句问候`, body);
    },
  });
  await f.setup();
  await json(f, "POST", smallTalkPath, { scene: "welcome" }, 400);
  await addProvider(f, "openai");
  await json(f, "PUT", settingsPath, {
    providerId: "openai",
    model: "fixture-model",
  });
  const welcome = (preview) =>
    json(f, "POST", smallTalkPath, { scene: "welcome", preview });
  const save = (date, content, version = 0) =>
    json(f, "PUT", "/api/assistant/diary?date=" + date, { content, version });
  await json(f, "POST", "/api/diary", {
    date: "2026-10-13",
    requestId: "d".repeat(32),
    content: "个人日记不进入问候",
  }, 201);
  const task = await f.create("today", "2026-10-13", "活动预览不进入问候");
  await json(f, "PATCH", "/api/tasks/" + task.id, { version: task.version, done: true });
  await f.db.prepare(
    "INSERT INTO mascot_diary_drafts(date, content, quiet, source) VALUES ('2026-10-12', '备用问候不进入问候', 0, 'fallback')",
  ).run();
  await save("2026-10-06", "七天前");
  const first = await welcome();
  assert.equal(first.text, "生成的第 1 句问候");
  assert.equal(first.scene, "welcome");
  assert.equal(calls[0].日期, "2026-10-13");
  assert.equal(calls[0].北京时间, "09:00");
  assert.deepEqual(calls[0].多云日记, []);
  await save("2026-10-07", "听了一首新歌");
  await f.db.prepare(
    "INSERT INTO mascot_diary_drafts(date, content, quiet, source) VALUES (?, ?, 0, 'ai')",
  ).bind("2026-10-13", "今天聊起了吉他").run();
  const draft = personalityTuning("gentle");
  draft.scenePrompts.welcome = "轻声问候。";
  const preview = await welcome({ id: "gentle", tuning: draft });
  assert.equal(preview.text, "生成的第 2 句问候");
  assert.equal(calls[1].场景, "轻声问候。");
  assert.deepEqual(calls[1].多云日记, [
    { date: "2026-10-13", content: "今天聊起了吉他" },
    { date: "2026-10-07", content: "听了一首新歌" },
  ]);
  await save("2026-10-13", "改成了钢琴");
  await save("2026-10-07", "", 1);
  await welcome();
  assert.equal(calls[2].场景, calls[0].场景);
  assert.deepEqual(calls[2].多云日记, [
    { date: "2026-10-13", content: "改成了钢琴" },
  ]);
  await json(f, "POST", smallTalkPath, { scene: "timed" });
  assert.ok(!Object.hasOwn(calls[3], "多云日记"));
  assert.doesNotMatch(JSON.stringify(calls), /个人日记不进入|活动预览不进入|七天前/);
  assert.deepEqual((await json(f, "GET", "/api/assistant/conversation")).messages, []);
});

test("登录问候缩短模型输入后仍用完整搭话记录查重", async (t) => {
  const calls = [];
  const repeated = "云".repeat(180);
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body.messages);
      return completion(repeated, body);
    },
  });
  await f.setup();
  await json(f, "PUT", providersPath, {
    id: "openai",
    name: "测试模型",
    protocol: "openai",
    apiKey: "fixture-api-key",
    baseUrl: "https://openai.local.test",
    models: [{ id: "fixture-model", inputTokenLimit: 800 }],
  });
  await json(f, "PUT", settingsPath, { providerId: "openai", model: "fixture-model" });
  await json(f, "PUT", "/api/assistant/diary", { version: 0, content: "蓝色便签" });
  const result = await json(f, "POST", smallTalkPath, {
    scene: "welcome",
    recent: [repeated, ...Array(5).fill("月".repeat(200))],
  }, 502);
  assert.match(result.error, /重复/);
  const [system, user] = calls[0];
  assert.ok(chatTextTokens(system.content, user.content) <= 800);
  assert.match(user.content, /蓝色便签/);
  assert.ok(!user.content.includes(repeated));
});

test("主动搭话按性格应用四个场景、字数及避重范围，预览不改写已保存的设置", async (t) => {
  const calls = [];
  let line = "再聊聊。";
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body.messages);
      return completion(line, body);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  await addProvider(f, "openai");
  const quiet = {
    ...personalityTuning("quiet"),
    label: "小星星",
    icon: "star",
    proactive: true,
    voice: "用轻快的语气。",
    scenePrompts: {
      welcome: "聊聊日记里提到的趣事。",
      timed: "问候一下。",
      operation: "提议一起整理。",
      finished: "送一朵小花。",
    },
    lengthGuide: "可以分两句。",
    maxChars: 4,
    repeatGuide: "不要用相同的开头。",
    recentCount: 2,
  };
  const easygoing = { ...personalityTuning("easygoing"), proactive: false };
  const settings = {
    providerId: "openai",
    model: "fixture-model",
    personality: "quiet",
    personalityOverrides: { quiet, easygoing },
  };
  await json(f, "PUT", settingsPath, settings);
  assert.deepEqual(await json(f, "GET", settingsPath), settings);
  const recent = ["再聊聊。", "上一条", "新话题"];
  const generate = (scene, status = 200, preview) =>
    json(f, "POST", smallTalkPath, { scene, recent, preview }, status);
  for (const [scene, prompt] of Object.entries(quiet.scenePrompts)) {
    assert.equal((await generate(scene)).text, line);
    const [system, user] = calls.at(-1);
    for (const hint of [
      quiet.label,
      quiet.voice,
      quiet.lengthGuide,
      quiet.repeatGuide,
      "不超过 4 字",
    ])
      assert.ok(system.content.includes(hint), hint);
    assert.doesNotMatch(system.content, /保持一句话|只输出一句|沉默寡言/);
    const context = JSON.parse(user.content);
    assert.equal(context.场景, prompt);
    assert.deepEqual(context.近期搭话, recent.slice(-2));
  }
  line = "再多说一句";
  assert.match((await generate("timed", 502)).error, /超过 4 字/);
  line = "新话题";
  assert.match((await generate("timed", 502)).error, /重复/);
  await json(f, "PUT", settingsPath, { personality: "easygoing" });
  for (const scene of Object.keys(quiet.scenePrompts))
    await generate(scene, 400);
  await generate("timed", 400, { id: "easygoing", tuning: easygoing });
  assert.equal(calls.length, 6);

  const preview = {
    id: "easygoing",
    tuning: {
      ...easygoing,
      proactive: true,
      label: "预览名称",
      voice: "说话有节奏。",
      recentCount: 0,
      scenePrompts: { ...easygoing.scenePrompts, timed: "聊未来。" },
      lengthGuide: "用两句话。",
      maxChars: 3,
    },
  };
  const reply = await generate("timed", 200, preview);
  assert.equal(reply.text, line);
  const [system, user] = calls.at(-1);
  assert.match(system.content, /预览名称/);
  assert.match(system.content, /说话有节奏/);
  assert.match(system.content, /用两句话/);
  assert.doesNotMatch(system.content, /近期搭话|避重/);
  assert.equal(JSON.parse(user.content).场景, "聊未来。");
  assert.ok(!Object.hasOwn(JSON.parse(user.content), "近期搭话"));
  await generate("timed", 400, {
    id: "easygoing",
    tuning: { ...preview.tuning, recentCount: -1 },
  });
  await generate("timed", 400);
  assert.deepEqual(await json(f, "GET", settingsPath), {
    ...settings,
    personality: "easygoing",
  });

  await json(f, "PUT", settingsPath, { personality: "quiet" });
  await json(f, "POST", chatPath, { ...question, space: "mascot" });
  assert.match(calls.at(-1)[0].content, /聊天性格是「小星星」/);
  await json(f, "PUT", settingsPath, { personalityOverrides: {} });
  await generate("timed", 400);
  await json(f, "PUT", settingsPath, { personality: "easygoing" });
  line = "新的一天。";
  await generate("timed");
  assert.match(calls.at(-1)[0].content, /随和/);
  assert.match(calls.at(-1)[0].content, /只输出一句简短、自然的口语/);
  assert.deepEqual(JSON.parse(calls.at(-1)[1].content).近期搭话, recent);
});

test("主动搭话支持放宽字数并保留接话，设置和场景参数越界不会写入或调用模型", async (t) => {
  const line = "云".repeat(499) + "🌟";
  let calls = 0;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls++;
      return completion(calls === 1 ? line : "好。", body);
    },
  });
  await f.setup();
  await addProvider(f, "openai");
  const tuning = {
    ...personalityTuning("cheerful"),
    maxChars: 500,
    recentCount: 12,
  };
  const saved = await json(f, "PUT", settingsPath, {
    providerId: "openai",
    model: "fixture-model",
    personality: "cheerful",
    personalityOverrides: { cheerful: tuning },
  });
  for (const invalid of [
    { label: "  " },
    { label: "名".repeat(17) },
    { label: "多\n云" },
    { icon: "toString" },
    { proactive: 0 },
    { lengthGuide: " " },
    { repeatGuide: "多".repeat(401) },
    { scenePrompts: { ...tuning.scenePrompts, welcome: " " } },
    { scenePrompts: { ...tuning.scenePrompts, operation: "" } },
    { scenePrompts: { finished: "鼓励" } },
    { maxChars: -1 },
    { maxChars: 0 },
    { maxChars: 501 },
    { maxChars: 2.5 },
    { recentCount: 13 },
    { recentCount: -1 },
    { recentCount: 1.5 },
  ])
    await json(
      f,
      "PUT",
      settingsPath,
      { personalityOverrides: { cheerful: { ...tuning, ...invalid } } },
      400,
    );
  assert.deepEqual(await json(f, "GET", settingsPath), saved);
  for (const recent of [Array(13).fill("一"), ["云".repeat(501)]])
    await json(f, "POST", smallTalkPath, { scene: "operation", recent }, 400);
  assert.equal(calls, 0);
  const opening = await json(f, "POST", smallTalkPath, {
    scene: "operation",
    recent: Array(12).fill("月".repeat(500)),
  });
  assert.equal(opening.text, line);
  await json(f, "POST", chatPath, { ...question, opening });
  assert.equal(calls, 2);
});

test("按功能保存模型，独立选择优先，恢复跟随时使用最新全局模型", async (t) => {
  const models = [];
  const f = await fixture(t, {
    outboundService: async (req) => {
      const body = await req.json();
      models.push(body.model);
      return completion("今天过得怎么样？", body);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  await addProvider(f, "openai");
  const bind = (model) => ({ providerId: "openai", model });
  const featureModels = {
    chat: bind("normal"),
    mascot: bind("mascot"),
    board: bind("board"),
    smallTalk: bind("greetings"),
    scheduled: bind("scheduled"),
    diary: bind("diary"),
  };
  const save = (fields, status) => json(f, "PUT", settingsPath, fields, status);
  await save({ ...bind("global"), featureModels });
  await save({ mascotPersona: "general" });
  assert.deepEqual(
    (await json(f, "GET", settingsPath)).featureModels,
    featureModels,
  );
  const chat = (options = {}) =>
    json(f, "POST", chatPath, { ...question, ...options });
  const greet = () => json(f, "POST", smallTalkPath, { scene: "welcome" });
  const first = await chat();
  await chat({ space: "mascot" });
  await chat(bind("explicit"));
  await greet();
  assert.deepEqual(models, ["normal", "mascot", "explicit", "greetings"]);
  for (const invalid of [
    "chat",
    [],
    null,
    { other: bind("x") },
    { board: null },
    { chat: { providerId: "openai" } },
    { diary: bind("bad model") },
    { scheduled: { providerId: "missing", model: "x" } },
  ]) {
    await save({ ...bind("should-not-save"), featureModels: invalid }, 400);
  }
  assert.equal((await json(f, "GET", settingsPath)).model, "global");
  await save({ ...bind("changed"), featureModels: { board: bind("board") } });
  assert.deepEqual((await json(f, "GET", settingsPath)).featureModels, {
    board: bind("board"),
  });
  await chat();
  await chat({ sessionId: first.session.id });
  await greet();
  assert.deepEqual(models.slice(-3), ["changed", "normal", "changed"]);
  await save({ featureModels: {} });
  assert.deepEqual((await json(f, "GET", settingsPath)).featureModels, {});
});
