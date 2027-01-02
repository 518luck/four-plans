import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, vi } from "vitest";
import { personalityTuning } from "../../shared/mascotPersonalities.mts";
import { messageTokens } from "../src/agent/context.ts";
import { chatEvents, completion, disableChatTitles, summaryInput } from "./chat-fixture.mjs";
import { applyMigration, fixture } from "./fixture.mjs";

const sessions = "/api/chat/sessions";
const chatHistory = sessions + "?space=chat";
const mascotHistory = sessions + "?space=mascot";
const sendPath = "/api/chat/send";
const missingId = "0".repeat(24);
const binding = { providerId: "fixture", model: "chat-model" };

test("per-personality adjustments persist and are used when replying to a greeting", async (t) => {
  let messages;
  const f = await fixture(t, {
    outboundService: async (request) => {
      messages = (await request.json()).messages;
      return completion("好。");
    },
  });
  await f.setup();
  await addProvider(f);
  const path = "/api/assistant/settings";
  const tuning = {
    pauseMinutes: [2 / 60, 4 / 60],
    smallTalkChance: 1,
    scenePrompts: {
      ...personalityTuning("chatty").scenePrompts,
      welcome: "问候时聊聊音乐。",
    },
    focus: "先试试「{title}」。",
    reminder: "{time} 提醒你做「{title}」。",
    voice: "用简短的问题接话。",
    smallTalkGuide: "可以聊聊音乐。",
  };
  const settings = {
    ...binding,
    personality: "chatty",
    personalityOverrides: { chatty: tuning },
  };
  await json(f, "PUT", path, settings);
  await json(f, "PUT", path, {
    ...settings,
    personalityOverrides: { chatty: { ...tuning, pauseMinutes: [4, 2] } },
  }, 400);
  await json(f, "PUT", path, { ...settings, personality: "quiet" });
  assert.deepEqual((await json(f, "GET", path)).personalityOverrides, settings.personalityOverrides);
  await json(f, "PUT", path, settings);
  const opening = await json(f, "POST", "/api/assistant/small-talk", {
    scene: "welcome",
  });
  assert.equal(JSON.parse(messages[1].content).场景, tuning.scenePrompts.welcome);
  await json(f, "POST", sendPath, { content: "我想先写周报。", opening });
  assert.equal(messages.at(-2).content, opening.text);
  assert.ok(messages[0].content.includes(tuning.voice));
});

async function json(f, method, path, body, status = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, status, await response.clone().text());
  return status === 204 ? undefined : response.json();
}

async function addProvider(f, limits) {
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: binding.model,
    ...(limits && { models: [{id: binding.model, ...limits}] }),
  });
}

test("the mascot role applies to its chat and generated small talk only", async (t) => {
  const prompts = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      prompts.push((await request.json()).messages[0].content);
      return completion("有空看看窗外，换个角度想一想。");
    },
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  const role = await json(f, "POST", "/api/chat/roles", {
    name: "灵感伙伴",
    instructions: "擅长发掘日常观察中的灵感。",
  }, 201);
  const path = "/api/assistant/settings";
  await json(f, "PUT", path, { ...binding, mascotPersona: `custom_${missingId}` }, 400);
  await json(f, "PUT", path, { ...binding, mascotPersona: role.id });
  await json(f, "PUT", path, { personality: "chatty" });
  const saved = await json(f, "GET", path);
  assert.ok(!Object.hasOwn(saved, "persona"));
  assert.equal(saved.mascotPersona, role.id);

  const message = { ...binding, content: "你好", includeContext: false };
  const chat = await json(f, "POST", sendPath, message);
  const mascot = await json(f, "POST", sendPath, { ...message, space: "mascot" });
  assert.equal(chat.session.persona, "");
  assert.equal(mascot.session.persona, role.id);
  assert.doesNotMatch(prompts[0], /通用助手|当前角色|灵感伙伴|话痨/);
  assert.ok(prompts[1].includes(role.instructions));
  await json(f, "POST", "/api/assistant/small-talk", { scene: "timed" });
  assert.ok(prompts[2].includes(role.instructions));
  assert.match(prompts[2], /话痨/);

  const reset = await json(f, "PUT", path, { mascotPersona: "" });
  assert.equal(reset.mascotPersona, undefined);
  const resumed = await json(f, "POST", sendPath, { ...message, space: "mascot" });
  assert.equal(resumed.session.persona, "general");
  assert.match(prompts[3], /通用助手/);
  await json(f, "POST", "/api/assistant/small-talk", { scene: "timed" });
  assert.match(prompts[4], /通用助手/);
  assert.doesNotMatch(prompts.slice(3).join(""), /灵感伙伴/);
});

test("the mascot uses the quit role only when explicitly selected, even with a quit profile", async (t) => {
  let messages;
  const relevantReply = "会议在下午三点。";
  const offTopicReply = relevantReply + "顺便问一句，想聊聊戒烟或者烟瘾吗？";
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      messages = body.messages;
      return completion(
        messages.at(-1).content === "会议几点开始？" ? offTopicReply : relevantReply,
        body,
      );
    },
  });
  await f.setup();
  await addProvider(f);
  await json(f, "PUT", "/api/assistant/settings", binding);
  await json(f, "POST", "/api/assistant/small-talk", { scene: "timed" });
  assert.match(messages[0].content, /通用助手/);
  assert.doesNotMatch(messages[0].content, /戒烟监督者/);

  const content = "你刚说会议是几点？";
  const request = { content, space: "mascot", includeContext: true };
  const first = await json(f, "POST", sendPath, {
    ...request,
    content: "会议几点开始？",
  });
  const { session } = await json(f, "POST", sendPath, request);

  assert.equal(session.persona, "general");
  assert.equal(messages.at(-1).content, content);
  assert.match(messages[0].content, /通用助手/);
  assert.doesNotMatch(messages[0].content, /今日 \/ 三天任务/);
  assert.match(messages[0].content, /助手此前的回复不能作为依据/);
  assert.doesNotMatch(messages[0].content, /戒烟监督者|尚未设置戒烟起点|本轮无烟/);
  assert.equal(
    messages.find(({ role }) => role === "assistant")?.content,
    relevantReply,
  );
  const savedReply = await f.db
    .prepare("SELECT content FROM ai_chat_messages WHERE id = ?")
    .bind(first.assistantMessage.id)
    .first("content");
  assert.equal(savedReply, offTopicReply);

  await json(f, "PUT", "/api/assistant/settings", { mascotPersona: "quit_coach" });
  const explicit = await json(f, "POST", sendPath, request);
  assert.equal(explicit.session.persona, "quit_coach");
  assert.match(messages[0].content, /遇到天气、日常问候等请求，直接按通用助手回应/);

  await json(f, "PUT", "/api/assistant/settings", { mascotPersona: "" });
  await json(f, "PUT", "/api/quit/profile", {
    startedAt: "2026-10-10T00:00:00Z",
    cigarettesPerDay: 20,
    cigarettesPerPack: 20,
    pricePerPack: 24,
  });
  const tracked = await json(f, "POST", sendPath, request);
  assert.equal(tracked.session.persona, "general");
  assert.doesNotMatch(messages[0].content, /本轮无烟/);
  assert.equal(messages.find(({ role }) => role === "assistant")?.content, offTopicReply);
  await json(f, "POST", "/api/assistant/small-talk", { scene: "timed" });
  assert.doesNotMatch(messages[0].content, /戒烟监督者/);
});

test("created chat roles are private and supply the instructions for new and ongoing chats", async (t) => {
  const rolesPath = "/api/chat/roles";
  const systems = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      systems.push((await request.json()).messages[0].content);
      return completion("已使用角色指令。");
    },
  });
  const input = {
    name: "写作教练",
    description: "适合检查文章结构和措辞。",
    instructions: "先给一个具体修改，再解释原因。",
  };
  await json(f, "GET", rolesPath, undefined, 401);
  await json(f, "POST", rolesPath, input, 401);
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);

  const { roles: originalRoles } = await json(f, "GET", rolesPath);
  assert.deepEqual(originalRoles.map(({ id, name }) => [id, name]), [
    ["quit_coach", "戒烟监督者"],
    ["strict_coach", "励志监督者"],
    ["warm_cheer", "可爱鼓励者"],
    ["general", "通用助手"],
  ]);
  assert.ok(originalRoles.every(({ instructions }) => instructions.length > 0));
  assert.ok(originalRoles.every(({ description }) => description.length > 0));
  await json(f, "POST", rolesPath, { ...input, instructions: " " }, 400);
  await json(f, "POST", rolesPath, { ...input, description: "字".repeat(161) }, 400);
  const role = await json(f, "POST", rolesPath, input, 201);
  assert.match(role.id, /^custom_[a-f0-9]{24}$/);
  assert.equal(role.enabled, true);
  assert.equal(role.description, input.description);
  assert.deepEqual(await json(f, "GET", rolesPath), { roles: [...originalRoles, role] });

  const message = { ...binding, content: "帮我润色一段文字", includeContext: false };
  await json(f, "POST", sendPath, { ...message, persona: `custom_${missingId}` }, 400);
  assert.equal(systems.length, 0);
  const first = await json(f, "POST", sendPath, { ...message, persona: role.id });
  assert.equal(first.session.persona, role.id);
  assert.ok(systems[0].includes(input.name) && systems[0].includes(input.instructions));
  assert.ok(systems[0].includes(input.description));

  const instructions = "直接给出改写后的文本。";
  const edited = await json(f, "PUT", `${rolesPath}/${role.id}`, {
    name: input.name,
    instructions,
  });
  assert.equal(edited.id, role.id);
  assert.equal(edited.description, input.description);
  const sessionPath = `${sessions}/${first.session.id}`;
  await json(f, "PATCH", sessionPath, { persona: "general" });
  await json(f, "PATCH", sessionPath, { persona: `custom_${missingId}` }, 400);
  await json(f, "PATCH", sessionPath, { persona: role.id });
  const next = await json(f, "POST", sendPath, { sessionId: first.session.id, content: "再试一次" });
  assert.equal(next.session.persona, role.id);
  assert.ok(systems[1].includes(instructions));
  assert.ok(!systems[1].includes(input.instructions));

  const cleared = await json(f, "PATCH", sessionPath, { persona: "" });
  assert.equal(cleared.persona, "");
  assert.equal((await json(f, "GET", sessionPath)).session.persona, "");
  await json(f, "POST", sendPath, { sessionId: first.session.id, content: "继续" });
  assert.doesNotMatch(systems[2], /当前角色|写作教练|聊天性格/);
  assert.ok(!systems[2].includes(instructions));
});

test("existing conversations and explicit selections use the editable original roles", async (t) => {
  const systems = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      systems.push((await request.json()).messages[0].content);
      return completion("收到。");
    },
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  const persona = "strict_coach";
  await json(f, "PUT", "/api/assistant/settings", binding);
  const existing = await json(f, "POST", sendPath, { persona, content: "你好", includeContext: false });
  assert.equal(existing.session.persona, persona);
  assert.match(systems[0], /帮你抓住重点，把行动落到今天。/);

  const change = {
    name: "行动教练",
    description: "用于梳理今天可落实的行动。",
    instructions: "给一条可在十分钟内完成的建议。",
  };
  assert.deepEqual(await json(f, "PUT", `/api/chat/roles/${persona}`, change), { id: persona, ...change, enabled: true });
  const continued = await json(f, "POST", sendPath, { sessionId: existing.session.id, content: "接着聊" });
  assert.equal(continued.session.persona, persona);
  const fresh = await json(f, "POST", sendPath, { persona, content: "开始新的对话", includeContext: false });
  assert.equal(fresh.session.persona, persona);
  for (const system of systems.slice(1)) {
    assert.ok(system.includes(change.name) && system.includes(change.instructions));
    assert.ok(system.includes(change.description));
    assert.ok(!system.includes("帮你抓住重点，把行动落到今天。"));
  }
});

test("upgraded roles start enabled and editing preserves each switch", async (t) => {
  const f = await fixture(t, {}, 34);
  await f.db
    .prepare(
      "INSERT INTO ai_chat_roles (id, name, instructions) VALUES ('custom_old', '旧角色', '旧指令')",
    )
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0035_ai_chat_role_enabled.sql", import.meta.url),
      "utf8",
    ),
  );
  const path = "/api/chat/roles";
  const toggle = (id, body, status) =>
    json(f, "PATCH", `${path}/${id}`, body, status);
  await toggle("general", { enabled: false }, 401);
  await f.setup();
  const { roles } = await json(f, "GET", path);
  assert.equal(roles.length, 5);
  assert.ok(roles.every((role) => role.enabled === true));
  await toggle("general", {}, 400);
  await toggle("general", { enabled: 0 }, 400);
  await toggle("missing", { enabled: true }, 404);
  const off = await toggle("custom_old", { enabled: false });
  assert.deepEqual(off, { ...roles.at(-1), enabled: false });
  const edit = { name: "新名称", instructions: "新指令" };
  const edited = await json(f, "PUT", `${path}/custom_old`, edit);
  assert.deepEqual(edited, { ...off, ...edit });
  assert.deepEqual((await json(f, "GET", path)).roles, [
    ...roles.slice(0, -1),
    edited,
  ]);
  assert.deepEqual(await toggle("custom_old", { enabled: true }), {
    ...edited,
    enabled: true,
  });
});

test("disabled roles pause saved chat and mascot instructions and cannot be selected", async (t) => {
  const prompts = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      prompts.push(body.messages[0].content);
      return completion("聊聊今天的计划吧。", body);
    },
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  const role = await json(
    f,
    "POST",
    "/api/chat/roles",
    {
      name: "旅行伙伴",
      description: "沿途风景",
      instructions: "先推荐出行方式。",
    },
    201,
  );
  const settings = "/api/assistant/settings";
  const persona = role.id;
  await json(f, "PUT", settings, {
    ...binding,
    mascotPersona: persona,
  });
  const message = { content: "你好", includeContext: false };
  const { session } = await json(f, "POST", sendPath, { ...message, persona });
  const resume = { content: "继续", sessionId: session.id };
  const toggle = (enabled) =>
    json(f, "PATCH", `/api/chat/roles/${persona}`, { enabled });
  await toggle(false);
  await json(f, "PUT", settings, { mascotPersona: persona }, 400);
  await json(f, "PATCH", `${sessions}/${session.id}`, { persona }, 400);
  for (const space of ["chat", "mascot"])
    await json(f, "POST", sendPath, { ...message, space, persona }, 400);
  assert.equal(prompts.length, 1);
  await json(f, "POST", sendPath, resume);
  await json(f, "POST", sendPath, message);
  await json(f, "POST", sendPath, { ...message, space: "mascot" });
  await json(f, "POST", "/api/assistant/small-talk", { scene: "timed" });
  for (const prompt of prompts.slice(1))
    assert.doesNotMatch(prompt, /旅行伙伴|沿途风景|先推荐出行方式/);
  await toggle(true);
  await json(f, "POST", sendPath, resume);
  assert.match(prompts.at(-1), /先推荐出行方式/);
  const detail = await json(f, "GET", `${sessions}/${session.id}`);
  assert.equal(detail.messages.length, 6);
  await json(f, "POST", "/api/assistant/small-talk", { scene: "timed" });
  assert.match(prompts.at(-1), /先推荐出行方式/);
});

test("the mascot skips disabled system roles even when all roles are off", async (t) => {
  let system;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      system = body.messages[0].content;
      return completion("你好。", body);
    },
  });
  await f.setup();
  await addProvider(f);
  const send = () =>
    json(f, "POST", sendPath, {
      ...binding,
      space: "mascot",
      content: "你好",
      includeContext: false,
    });
  const disable = (id) =>
    json(f, "PATCH", `/api/chat/roles/${id}`, { enabled: false });
  await disable("general");
  await send();
  assert.doesNotMatch(system, /通用助手|戒烟监督者/);
  for (const id of ["strict_coach", "warm_cheer", "quit_coach"])
    await disable(id);
  await send();
  assert.doesNotMatch(system, /通用助手|戒烟监督者|当前角色/);
});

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
  await disableChatTitles(f);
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
  assert.equal(calls.at(-1).max_tokens, 2048);
  assert.equal(calls.at(-1).thinking.type, "adaptive");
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
  await disableChatTitles(f);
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
  assert.deepEqual(board, {
    ...chat,
    stream: true,
    stream_options: { include_usage: true },
  });
  const { usage } = events.at(-1).result.assistantMessage;
  assert.equal(usage.estimated, true);
  assert.ok(usage.contextTokens > 0);
  assert.equal(usage.turn, undefined);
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
      write({
        choices: [],
        usage: {
          prompt_tokens: 950,
          prompt_cache_hit_tokens: 700,
          completion_tokens: 50,
          completion_tokens_details: { reasoning_tokens: 20 },
          total_tokens: 1000,
        },
      });
      write("[DONE]");
      upstream.close();
    }
    await f.setup();
    await addProvider(f);
    await disableChatTitles(f);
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
    assert.deepEqual((await json(f, "GET", chatHistory)).sessions, []);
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
    assert.equal(userMessage.usage, undefined);
    const { timing, ...counts } = assistantMessage.usage;
    assert.ok(timing.firstTextMs >= 0);
    assert.ok(timing.elapsedMs >= timing.firstTextMs);
    assert.deepEqual(counts, {
      contextTokens: 1000,
      estimated: false,
      turn: {
        input: 250,
        output: 50,
        cacheRead: 700,
        cacheWrite: 0,
        totalTokens: 1000,
      },
    });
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

test("直接流式输出后遇到可重试断流不自动重试，已展示的增量只出现一次", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls++;
      const body = await request.json();
      if (calls > 1)
        return completion("重试成功", { stream: true, model: body.model });
      return new Response(
        'data: {"choices":[{"delta":{"content":"已显示的"}}]}\n\ndata: {"error":{"message":"Network connection lost"}}\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  const response = await f.send(
    "POST",
    sendPath,
    { ...binding, content: "继续", includeContext: false },
    { Accept: "application/x-ndjson" },
  );
  const events = await Array.fromAsync(chatEvents(response));
  assert.equal(calls, 1);
  assert.deepEqual(
    events.filter((event) => event.type === "delta").map((event) => event.text),
    ["已显示的"],
  );
  assert.equal(events.at(-1).type, "error");
  assert.deepEqual((await json(f, "GET", chatHistory)).sessions, []);
});

test("chat endpoints require login and validate session settings and sends", async (t) => {
  const f = await fixture(t);
  for (const [method, path, body] of [
    ["GET", chatHistory],
    ["GET", sessions + "/" + missingId],
    ["PATCH", sessions + "/" + missingId, { title: "新标题" }],
    ["DELETE", sessions + "/" + missingId],
    ["POST", sendPath, { content: "你好" }],
    ["DELETE", sendPath + "/" + "a".repeat(32)],
  ]) {
    await json(f, method, path, body, 401);
  }
  await f.setup();
  assert.deepEqual(await json(f, "GET", chatHistory), {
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
  assert.deepEqual(await json(f, "GET", chatHistory), {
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
    await disableChatTitles(f);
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
    assert.deepEqual(await json(f, "GET", chatHistory), {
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
  await disableChatTitles(f);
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

test("pinning an older chat preserves recency, including across a schema upgrade", async (t) => {
  const f = await fixture(t, {}, 36);
  const old = "a".repeat(24);
  const recent = "b".repeat(24);
  for (const [id, date] of [
    [old, "2026-10-10"],
    [recent, "2026-10-12"],
  ]) {
    await f.db
      .prepare(
        "INSERT INTO ai_chat_sessions (id,title,created_at,updated_at) VALUES (?1,?1,?2,?2)",
      )
      .bind(id, date + "T09:00:00.000Z")
      .run();
  }
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0037_ai_chat_session_pinned.sql", import.meta.url),
      "utf8",
    ),
  );
  await f.db
    .prepare(
      "INSERT INTO ai_chat_messages(id,session_id,role,content,created_at) VALUES('legacy',?,'assistant','已保存的回复','2026')",
    )
    .bind(old)
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0041_ai_chat_usage.sql", import.meta.url),
      "utf8",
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
  const path = sessions + "/" + old;
  await json(f, "PATCH", path, { pinned: true }, 401);
  await f.setup();
  const list = async () => (await json(f, "GET", chatHistory)).sessions;
  const [newer, older] = await list();
  assert.equal(older.id, old);
  assert.equal(older.pinned, false);
  await json(f, "PATCH", path, { pinned: 1 }, 400);
  await json(f, "PATCH", path, { pinned: "false" }, 400);
  await json(f, "PATCH", sessions + "/" + missingId, { pinned: true }, 404);
  const pinned = await json(f, "PATCH", path, { pinned: true });
  assert.deepEqual(pinned, { ...older, pinned: true });
  const upgraded = await json(f, "GET", path);
  assert.deepEqual(upgraded.session, pinned);
  assert.equal(upgraded.messages[0].content, "已保存的回复");
  assert.equal(upgraded.messages[0].thinking, undefined);
  assert.equal(upgraded.messages[0].usage, undefined);
  assert.deepEqual(await list(), [pinned, newer]);
  assert.deepEqual(await json(f, "PATCH", path, { pinned: false }), older);
  assert.deepEqual(await list(), [newer, older]);
});

test("history pages can cross from older pins into newer unpinned sessions", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await f.db
    .prepare(
      `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 103)
     INSERT INTO ai_chat_sessions (id,title,pinned,created_at,updated_at)
     SELECT printf('%024x',n), printf('对话 %d',n), n <= 101, ?1,
            CASE WHEN n <= 101 THEN ?1 ELSE ?2 END FROM seq`,
    )
    .bind("2026-10-10T00:00:00.000Z", "2026-10-11T00:00:00.000Z")
    .run();
  const first = await json(f, "GET", chatHistory);
  assert.equal(first.sessions.length, 100);
  assert.ok(first.sessions.every(({ pinned }) => pinned));
  const next = await json(
    f,
    "GET",
    chatHistory + "&cursor=" + encodeURIComponent(first.nextCursor),
  );
  assert.deepEqual(
    next.sessions.map(({ title }) => title),
    ["对话 1", "对话 103", "对话 102"],
  );
  assert.equal(
    new Set([...first.sessions, ...next.sessions].map(({ id }) => id)).size,
    103,
  );
  assert.equal(next.nextCursor, null);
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
  const first = await json(f, "GET", chatHistory);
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
    chatHistory + "&cursor=" + encodeURIComponent(first.nextCursor),
  );
  assert.deepEqual(
    next.sessions.map(({ title }) => title),
    ["对话 3", "对话 2", "对话 1"],
  );
  assert.equal(next.nextCursor, null);
  await json(f, "GET", chatHistory + "&cursor=invalid", undefined, 400);
});

async function addChatSession(
  f,
  {
    id,
    title,
    pinned = false,
    space = "chat",
    at = "2026-10-01T00:00:00.000Z",
    messages = [],
  },
) {
  await f.db
    .prepare(
      `INSERT INTO ai_chat_sessions
       (id,title,pinned,space,created_at,updated_at) VALUES (?,?,?,?,?,?)`,
    )
    .bind(id, title, Number(pinned), space, at, at)
    .run();
  for (const [index, message] of messages.entries())
    await f.db
      .prepare(
        `INSERT INTO ai_chat_messages (id,session_id,role,content,created_at)
         VALUES (?,?,?,?,?)`,
      )
      .bind(
        `${id}-m${index}`,
        id,
        message.role,
        message.content,
        message.at ?? at,
      )
      .run();
}

test("history search matches titles and message content literally and returns body snippets", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const ids = {
    pinned: "1".repeat(24),
    user: "2".repeat(24),
    assistant: "3".repeat(24),
    titleCase: "4".repeat(24),
    contentCase: "5".repeat(24),
    percent: "6".repeat(24),
    thousand: "7".repeat(24),
    underscore: "8".repeat(24),
    wildcard: "9".repeat(24),
    mascot: "a".repeat(24),
  };
  const longText =
    "  \n" +
    ["开头", "", "前".repeat(12) + "\t目标词", "后".repeat(60)].join("\n") +
    "\n  ";
  await addChatSession(f, {
    id: ids.pinned,
    title: "置顶 目标词",
    pinned: true,
    at: "2026-10-09T00:00:00.000Z",
    messages: [{ role: "user", content: "置顶会话的普通正文" }],
  });
  await addChatSession(f, {
    id: ids.user,
    title: "用户消息",
    at: "2026-10-10T00:00:00.000Z",
    messages: [
      { role: "user", content: longText },
      {
        role: "assistant",
        content: "较晚命中 目标词",
        at: "2026-10-10T00:00:00.000Z",
      },
    ],
  });
  await addChatSession(f, {
    id: ids.assistant,
    title: "助手消息",
    at: "2026-10-11T00:00:00.000Z",
    messages: [
      { role: "user", content: "先问一句" },
      {
        role: "assistant",
        content: "回复里包含 目标词 和\nmultiple   spaces",
      },
    ],
  });
  await addChatSession(f, {
    id: ids.titleCase,
    title: "MiXeD Needle",
    at: "2026-10-08T00:00:00.000Z",
    messages: [{ role: "user", content: "正文没有那个词" }],
  });
  await addChatSession(f, {
    id: ids.contentCase,
    title: "大小写正文",
    at: "2026-10-08T12:00:00.000Z",
    messages: [{ role: "user", content: "看看 Mixed Needle 在这里" }],
  });
  await addChatSession(f, {
    id: ids.percent,
    title: "完成 100% 计划",
    at: "2026-10-07T00:00:00.000Z",
    messages: [{ role: "user", content: "百分号会话" }],
  });
  await addChatSession(f, {
    id: ids.thousand,
    title: "完成 1000 计划",
    at: "2026-10-07T00:00:00.000Z",
    messages: [{ role: "user", content: "千位会话" }],
  });
  await addChatSession(f, {
    id: ids.underscore,
    title: "变量 a_b 检查",
    at: "2026-10-07T00:00:00.000Z",
    messages: [{ role: "user", content: "下划线会话" }],
  });
  await addChatSession(f, {
    id: ids.wildcard,
    title: "变量 axb 检查",
    at: "2026-10-07T00:00:00.000Z",
    messages: [{ role: "user", content: "通配会话" }],
  });
  await addChatSession(f, {
    id: ids.mascot,
    title: "多云 目标词",
    pinned: true,
    space: "mascot",
    at: "2026-10-12T00:00:00.000Z",
    messages: [{ role: "user", content: "多云的正文" }],
  });
  const search = (term, space = "chat") =>
    json(f, "GET", `${sessions}?space=${space}&q=${encodeURIComponent(term)}`);

  const target = await search("  目标词  ");
  assert.deepEqual(
    target.sessions.map(({ id }) => id),
    [ids.pinned, ids.assistant, ids.user],
  );
  assert.ok(target.sessions.every(({ space }) => space === "chat"));
  assert.equal("match" in target.sessions[0], false);
  assert.equal(
    target.sessions[1].match,
    "回复里包含 目标词 和 multiple spaces",
  );
  const expected = "…" + "前".repeat(7) + " 目标词 " + "后".repeat(44) + "…";
  assert.equal(target.sessions[2].match, expected);
  assert.equal([...expected].length, 58);
  assert.ok(!target.sessions[2].match.includes("较晚命中"));

  const mixed = await search("mixed needle");
  assert.deepEqual(
    mixed.sessions.map(({ id }) => id),
    [ids.contentCase, ids.titleCase],
  );
  assert.match(mixed.sessions[0].match, /Mixed Needle/);
  assert.equal("match" in mixed.sessions[1], false);

  assert.deepEqual(
    (await search("100%")).sessions.map(({ id }) => id),
    [ids.percent],
  );
  assert.deepEqual(
    (await search("%")).sessions.map(({ id }) => id),
    [ids.percent],
  );
  assert.deepEqual(
    (await search("1000")).sessions.map(({ id }) => id),
    [ids.thousand],
  );
  assert.deepEqual(
    (await search("a_b")).sessions.map(({ id }) => id),
    [ids.underscore],
  );
  assert.deepEqual(
    (await search("_")).sessions.map(({ id }) => id),
    [ids.underscore],
  );
  assert.deepEqual(
    (await search("axb")).sessions.map(({ id }) => id),
    [ids.wildcard],
  );

  const mascot = await search("目标词", "mascot");
  assert.deepEqual(
    mascot.sessions.map(({ id }) => id),
    [ids.mascot],
  );
  assert.equal("match" in mascot.sessions[0], false);

  const all = await json(f, "GET", chatHistory);
  assert.equal(all.sessions.length, 9);
  assert.ok(all.sessions.every((session) => session.space === "chat"));
  assert.ok(all.sessions.every((session) => !("match" in session)));
  const detail = await json(f, "GET", `${sessions}/${ids.user}`);
  assert.equal("match" in detail.session, false);
  assert.equal(detail.messages[0].content, longText);
});

test("history search pages more than 100 matches with the cursor and keeps pinned order", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const stamp = "2026-10-13T00:00:00.000Z";
  await f.db
    .prepare(
      `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 103)
       INSERT INTO ai_chat_sessions (id,title,pinned,created_at,updated_at)
       SELECT printf('%024x',n), printf('搜索 对话 %d',n), n <= 4, ?1, ?1 FROM seq`,
    )
    .bind(stamp)
    .run();
  await f.db
    .prepare(
      "INSERT INTO ai_chat_sessions (id,title,created_at,updated_at) VALUES (?,?,?,?)",
    )
    .bind("e".repeat(24), "其他 对话", stamp, stamp)
    .run();
  const mascotId = "f".repeat(24);
  await f.db
    .prepare(
      "INSERT INTO ai_chat_sessions (id,title,pinned,space,created_at,updated_at) VALUES (?,?,1,'mascot',?,?)",
    )
    .bind(
      mascotId,
      "搜索 多云",
      "2026-10-14T00:00:00.000Z",
      "2026-10-14T00:00:00.000Z",
    )
    .run();
  const query = `&q=${encodeURIComponent("搜索")}`;
  const first = await json(f, "GET", chatHistory + query);
  assert.equal(first.sessions.length, 100);
  assert.ok(first.nextCursor);
  assert.deepEqual(
    first.sessions.slice(0, 4).map(({ title }) => title),
    ["搜索 对话 4", "搜索 对话 3", "搜索 对话 2", "搜索 对话 1"],
  );
  assert.ok(first.sessions.slice(0, 4).every(({ pinned }) => pinned));
  assert.ok(first.sessions.slice(4).every(({ pinned }) => !pinned));
  assert.equal(first.sessions.at(-1).title, "搜索 对话 8");
  assert.ok(first.sessions.every(({ space }) => space === "chat"));
  const next = await json(
    f,
    "GET",
    chatHistory + query + "&cursor=" + encodeURIComponent(first.nextCursor),
  );
  assert.deepEqual(
    next.sessions.map(({ title }) => title),
    ["搜索 对话 7", "搜索 对话 6", "搜索 对话 5"],
  );
  assert.equal(next.nextCursor, null);
  const found = [...first.sessions, ...next.sessions].map(({ id }) => id);
  assert.equal(new Set(found).size, 103);
  assert.deepEqual(
    found.sort(),
    Array.from({ length: 103 }, (_, index) =>
      (index + 1).toString(16).padStart(24, "0"),
    ).sort(),
  );
  await json(f, "GET", chatHistory + query + "&cursor=invalid", undefined, 400);
  const mascot = await json(
    f,
    "GET",
    mascotHistory + "&q=" + encodeURIComponent("搜索"),
  );
  assert.deepEqual(
    mascot.sessions.map(({ id }) => id),
    [mascotId],
  );
});

test("history search trims the query, limits its code points and treats blank queries as no search", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const firstId = "1".repeat(24);
  const secondId = "2".repeat(24);
  await addChatSession(f, {
    id: firstId,
    title: "保留 第一",
    at: "2026-10-10T00:00:00.000Z",
    messages: [{ role: "user", content: "正文保留内容" }],
  });
  await addChatSession(f, {
    id: secondId,
    title: "保留 第二",
    at: "2026-10-11T00:00:00.000Z",
  });
  const baseline = await json(f, "GET", chatHistory);
  assert.deepEqual(
    baseline.sessions.map(({ id }) => id),
    [secondId, firstId],
  );
  assert.ok(baseline.sessions.every((session) => !("match" in session)));
  for (const blank of ["", " ", "   ", "\t\n"]) {
    const found = await json(
      f,
      "GET",
      chatHistory + "&q=" + encodeURIComponent(blank),
    );
    assert.deepEqual(found, baseline);
  }
  const limit = "字".repeat(80);
  const atLimit = await json(
    f,
    "GET",
    chatHistory + "&q=" + encodeURIComponent(" " + limit + " "),
  );
  assert.deepEqual(atLimit, { sessions: [], nextCursor: null });
  const emojiLimit = await json(
    f,
    "GET",
    chatHistory + "&q=" + encodeURIComponent("😀".repeat(80)),
  );
  assert.deepEqual(emojiLimit.sessions, []);
  for (const tooLong of [
    "字".repeat(81),
    "😀".repeat(81),
    " " + "字".repeat(81) + " ",
  ]) {
    const response = await f.send(
      "GET",
      chatHistory + "&q=" + encodeURIComponent(tooLong),
    );
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "搜索关键词需为 1–80 字");
  }
});

test("chat saves ordered turns, shares context and personas, and supports rename and cascade delete", async (t) => {
  const upstream = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      assert.equal(new URL(request.url).pathname, "/v1/chat/completions");
      assert.equal(request.headers.get("authorization"), "Bearer fixture-key");
      upstream.push(await request.json());
      return completion("这是 **具体建议**", upstream.at(-1));
    },
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  await json(f, "PUT", "/api/assistant/settings", binding);
  await f.create("today", "2026-10-13", "准备汇报");
  await json(f, "PUT", "/api/quit/profile", {
    startedAt: "2026-10-10T00:00:00Z",
    cigarettesPerDay: 20,
    cigarettesPerPack: 20,
    pricePerPack: 24,
  });
  const content = "字".repeat(26) + "。第二句话。";
  const first = await json(f, "POST", sendPath, {
    persona: "warm_cheer",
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
  assert.deepEqual(upstream[0].tools.map((tool) => tool.function.name), [
    "skill",
    "read_plans",
    "read_quit_summary",
  ]);
  assert.doesNotMatch(upstream[0].messages[0].content, /准备汇报|本轮无烟/);
  assert.doesNotMatch(upstream[0].messages[0].content, /方括号情绪标签/);

  await json(f, "PATCH", path, { pinned: true });
  const patched = await json(f, "PATCH", path, {
    title: "  汇报计划  ",
    persona: "quit_coach",
    includeContext: false,
    model: "second-model",
  });
  assert.equal(patched.title, "汇报计划");
  assert.equal(patched.pinned, true);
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
  assert.equal(upstream[1].tools, undefined);
  assert.match(system.content, /戒烟监督者/);
  assert.doesNotMatch(system.content, /准备汇报|本轮无烟/);
  assert.deepEqual(conversation, [
    { role: "user", content },
    { role: "assistant", content: first.assistantMessage.content },
    { role: "user", content: followUp },
  ]);
  assert.deepEqual(await json(f, "GET", chatHistory), {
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
  assert.deepEqual(await json(f, "GET", chatHistory), {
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

test("普通聊天采用 Pi 官方输出上限，区分同名代理和供应商声明，按剩余窗口缩减", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (req) => {
      const body = await req.json();
      calls.push(body);
      return completion("好", body);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const model = "deepseek-flash";
  const official = "https://api.deepseek.com/v1";
  async function send(baseUrl, limits, content = "你好") {
    await json(f, "PUT", "/api/settings/llm-providers", {
      id: binding.providerId,
      name: "测试",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl,
      defaultModel: model,
      models: [{ id: model, ...limits }],
    });
    await json(f, "POST", sendPath, {
      ...binding,
      model,
      content,
      includeContext: false,
    });
    return calls.at(-1).max_tokens;
  }
  assert.equal(await send(official, {}), 384_000);
  assert.equal(await send(official, { contextWindow: 1_000_000 }), 384_000);
  assert.equal(await send(official, { maxOutputTokens: 48_000 }), 48_000);
  const proxy = "https://chat.local.test";
  assert.notEqual(await send(proxy, {}), 384_000);
  const limits = { contextWindow: 16_384, maxOutputTokens: 16_384 };
  const short = await send(proxy, limits);
  assert.ok(short > 4096 && short < limits.contextWindow);
  const long = await send(proxy, limits, "读书会".repeat(800));
  assert.ok(long > 0 && long < short);
});

test("DSH 适配器从官方目录识别 1M 窗口，跨页读取历史，只在超过 983,616 Token 后压缩", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      if (body.messages[1]?.content.startsWith("<conversation>")) {
        return completion("保留先前约定");
      }
      const content = body.messages.at(-1).content;
      const tokens =
        content === "甲" ? 983_615 : content === "乙" ? 983_616 : 14_000;
      return completion("收到", body, [], {
        prompt_tokens: tokens - 10,
        completion_tokens: 10,
      });
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const model = "deepseek-flash";
  const save = async (baseUrl, limits = {}) => {
    const { provider } = await json(f, "PUT", "/api/settings/llm-providers", {
      id: binding.providerId,
      name: "DeepSeek",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl,
      defaultModel: model,
      models: [{ id: model, ...limits }],
    });
    return provider.models[0];
  };
  const official = "https://api.deepseek.com/v1";
  assert.equal((await save(official)).catalogContextWindow, 1_000_000);
  const { session } = await json(f, "POST", sendPath, {
    ...binding,
    model,
    includeContext: false,
    content: "最早的约定",
  });
  const insert = f.db.prepare(
    "INSERT INTO ai_chat_messages (id,session_id,role,content,model,created_at) VALUES (?,?,?,?,?,?)",
  );
  await f.db.batch(
    Array.from({ length: 140 }, (_, i) =>
      insert.bind(
        "entry" + i,
        session.id,
        i % 2 ? "assistant" : "user",
        ("片段" + i).padEnd(600, "a"),
        i % 2 ? model : "",
        "2026-10-13T01:00:01Z",
      ),
    ),
  );
  await f.now("2026-10-13T01:00:02Z");
  const send = (content) =>
    json(f, "POST", sendPath, { sessionId: session.id, content });
  await send("甲");
  assert.equal(calls[1].messages.length, 144);
  assert.equal(calls[1].messages[1].content, "最早的约定");
  await send("乙"); // Estimate one token for this question. Equality does not trigger.
  assert.equal(calls.length, 3);
  const globalModel = { providerId: binding.providerId, model: "global-model" };
  await json(f, "PUT", "/api/assistant/settings", {
    ...globalModel,
    featureModels: { compaction: { providerId: binding.providerId, model: "summary-only" } },
  });
  await send("丙");
  assert.equal(calls.length, 5);
  assert.equal(calls[3].model, "summary-only");
  assert.equal(calls[4].model, model);
  await json(f, "PUT", "/api/assistant/settings", { featureModels: {} });
  assert.match(calls[3].messages[0].content, /context summarization assistant/);
  const compressed = summaryInput(calls[3].messages[1].content);
  assert.equal(compressed.messages[0].content, "最早的约定");
  assert.equal(compressed.messages.length + calls[4].messages.length - 2, 146);
  assert.match(calls[4].messages[0].content, /保留先前约定/);
  const { runs } = await json(
    f,
    "GET",
    sessions + "/" + session.id + "/trajectory",
  );
  assert.match(
    runs.flatMap((run) => run.records).find((r) => r.kind === "compacted")
      .compaction.trigger,
    /983617.*983616.*1000000/,
  );

  const proxy = await save("https://chat.local.test");
  assert.equal(proxy.catalogContextWindow, undefined);
  await send("甲");
  await send("丙");
  assert.equal(calls.length, 7);
  assert.ok(calls.at(-1).messages.length > 128);

  const override = await save(official, { contextWindow: 16_000 });
  assert.equal(override.contextWindow, 16_000);
  assert.equal(override.catalogContextWindow, undefined);
  await send("使用已保存的小窗口");
  assert.equal(calls[7].model, globalModel.model);
  assert.equal(calls.at(-1).model, model);
  assert.match(calls[7].messages[0].content, /context summarization assistant/);
  assert.equal(
    summaryInput(calls[7].messages[1].content).previousSummary,
    "保留先前约定",
  );
});

test("只设置单模型压缩阈值时，超过阈值才压缩，轨迹不虚构窗口", async (t) => {
  const summaries = [];
  let mainPrompt;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      const prompt = body.messages[1].content;
      if (prompt.startsWith("<conversation>")) {
        summaries.push(summaryInput(prompt));
        return completion("约定周五见", body);
      }
      const content = body.messages.at(-1).content;
      mainPrompt = body.messages[0].content;
      return completion("收到", body, [], {
        prompt_tokens: content === "甲" ? 127_989 : 127_990,
        completion_tokens: 10,
      });
    },
  });
  await f.setup();
  await disableChatTitles(f);
  await addProvider(f, { custom: true, compactionThreshold: 128_000 });
  const { session } = await json(f, "POST", sendPath, {
    ...binding,
    includeContext: false,
    content: "甲",
  });
  const send = (content) =>
    json(f, "POST", sendPath, { sessionId: session.id, content });
  await send("乙");
  assert.equal(summaries.length, 0);
  await send("丙");
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].messages[0].content, "甲");
  assert.match(mainPrompt, /约定周五见/);
  const { runs } = await json(
    f,
    "GET",
    sessions + "/" + session.id + "/trajectory",
  );
  const { trigger } = runs
    .flatMap((run) => run.records)
    .find((r) => r.kind === "compacted").compaction;
  assert.match(trigger, /128001.*128000/);
  assert.doesNotMatch(trigger, /上限|Infinity|undefined/);
});

test("chat compacts older turns, reuses its summary, and leaves the full history readable", async (t) => {
  let fail = false;
  let sent;
  const question = (index) => ("第 " + index + " 条").padEnd(1360, "a");
  const summaries = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      sent = await request.json();
      if (sent.messages[0].content.startsWith("You are a context summarization assistant")) {
        summaries.push(summaryInput(sent.messages[1].content));
        return completion(`较早聊天摘要 ${summaries.length}`, {}, [], {
          prompt_tokens: 1000,
          completion_tokens: 100,
        });
      }
      return fail
        ? new Response("Unavailable", { status: 503 })
        : completion("收到。", {}, [], {
            prompt_tokens: [12, 19].some(i => sent.messages.at(-1).content === question(i)) ? 3500 : 400,
            completion_tokens: 50,
          });
    },
  });
  await f.setup();
  await addProvider(f, {inputTokenLimit: 4096});
  await disableChatTitles(f);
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
  assert.deepEqual(await json(f, "GET", chatHistory), {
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
    content: question(0),
  });
  for (let index = 1; index <= 13; index++) {
    await json(f, "POST", sendPath, {
      sessionId: session.id,
      content: question(index),
    });
  }
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].previousSummary, "");
  assert.deepEqual(summaries[0].messages[0], {
    role: "user",
    content: question(0),
  });
  assert.equal(summaries[0].messages.length, 14);
  assert.match(sent.messages[0].content, /较早聊天摘要 1/);
  assert.equal(sent.messages.length, 14);
  assert.deepEqual(sent.messages[1], { role: "user", content: question(7) });
  assert.deepEqual(sent.messages.at(-1), { role: "user", content: question(13) });
  const path = sessions + "/" + session.id;
  const history = (await json(f, "GET", path)).messages;
  assert.equal(history.length, 28);
  assert.equal(history.at(-3).usage.turn.totalTokens, 3550);
  const { timing, ...counts } = history.at(-1).usage;
  assert.equal(timing.firstTextMs, undefined);
  assert.ok(timing.elapsedMs >= 0);
  assert.deepEqual(counts, {
    contextTokens: 450,
    estimated: false,
    turn: {
      input: 1400,
      output: 150,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 1550,
    },
  });

  await json(f, "POST", sendPath, { sessionId: session.id, content: question(14) });
  assert.equal(summaries.length, 1);
  assert.match(sent.messages[0].content, /较早聊天摘要 1/);
  await json(f, "POST", sendPath, { ...options, content: "新会话" });
  assert.doesNotMatch(sent.messages[0].content, /较早聊天摘要/);

  for (let index = 15; index <= 20; index++) {
    await json(f, "POST", sendPath, {
      sessionId: session.id,
      content: question(index),
    });
  }
  assert.equal(summaries.length, 2);
  assert.equal(summaries[1].previousSummary, "较早聊天摘要 1");
  assert.deepEqual(summaries[1].messages[0], {
    role: "user",
    content: question(7),
  });
  assert.match(sent.messages[0].content, /较早聊天摘要 2/);
  const before = await json(f, "GET", path);
  const page = await json(f, "GET", path + "/trajectory");
  const compactions = page.runs.flatMap(({ records }) => {
    const compaction = records.find((record) => record.kind === "compacted");
    if (!compaction) return [];
    assert.equal(records[0].kind, "user");
    assert.equal(records.filter((r) => r.kind === "user").length, 1);
    return [compaction];
  });
  assert.deepEqual(compactions.map((record) => record.text), [
    "较早聊天摘要 1",
    "较早聊天摘要 2",
  ]);
  assert.equal(before.messages.length, 42);
  assert.equal(before.messages[0].content, question(0));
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

test("token budget compacts short message lists and failed attempts do not advance the checkpoint", async (t) => {
  let failSummary = true;
  let replies = 0;
  let failReply = false;
  let summaryAttempts = 0;
  let mainPrompt;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      if (body.messages[0].content.startsWith("You are a context summarization assistant")) {
        summaryAttempts++;
        assert.doesNotMatch(JSON.stringify(body), /私人日记只供多云读取/);
        assert.doesNotMatch(body.messages[1].content, /当前请求/);
        return failSummary
          ? new Response("Unavailable", { status: 503 })
          : completion("已压缩较早聊天。");
      }
      mainPrompt = body.messages[0].content;
      return failReply
        ? new Response("Unavailable", { status: 503 })
        : completion("x".repeat(5000), body, [], {prompt_tokens: ++replies >= 5 ? 14_000 : 5000, completion_tokens: 1000});
    },
  });
  await f.setup();
  await addProvider(f, {inputTokenLimit: 17000});
  await disableChatTitles(f);
  await json(f, "PUT", "/api/assistant/diary", {
    content: "私人日记只供多云读取",
    version: 0,
  });
  const { session } = await json(f, "POST", sendPath, {
    ...binding,
    space: "mascot",
    includeContext: false,
    content: "y".repeat(3900),
  });
  for (let index = 0; index < 4; index++) {
    await json(f, "POST", sendPath, {
      sessionId: session.id,
      includeContext: false,
      content: "z".repeat(3900),
    });
  }
  assert.equal(summaryAttempts, 0);
  const turn = { sessionId: session.id, content: "当前请求" };
  const readCheckpoint = () =>
    f.db
      .prepare("SELECT compacted_through FROM ai_chat_sessions WHERE id = ?")
      .bind(session.id)
      .first("compacted_through");
  await json(f, "POST", sendPath, turn);
  assert.equal(summaryAttempts, 1);
  assert.equal(await readCheckpoint(), "");
  assert.match(mainPrompt, /私人日记只供多云读取/);

  failSummary = false;
  failReply = true;
  await json(f, "POST", sendPath, turn, 400);
  // The summarizer handles the history and the prefix of the split turn separately.
  assert.equal(summaryAttempts, 3);
  assert.equal(await readCheckpoint(), "");

  failReply = false;
  await json(f, "POST", sendPath, turn);
  assert.equal(summaryAttempts, 5);
  assert.ok(await readCheckpoint());
  assert.match(mainPrompt, /Turn Context/);
  assert.match(mainPrompt, /已压缩较早聊天/);
  assert.match(mainPrompt, /私人日记只供多云读取/);
  assert.equal(
    (await json(f, "GET", sessions + "/" + session.id)).messages.length,
    14,
  );
});

test("chat uses the selected model window instead of the fixed message count", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      if (body.messages[0].content.startsWith("You are a context summarization assistant"))
        return completion("较早约定的摘要。 ");
      return completion("收到。");
    },
  });
  await f.setup();
  await disableChatTitles(f);
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "不同窗口的模型",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: "large-window",
    models: [
      { id: "large-window", contextWindow: 64_000, maxOutputTokens: 8_000 },
      { id: "small-window", contextWindow: 4_096, maxOutputTokens: 600 },
    ],
  });
  const original = "最早的消息" + "a".repeat(1000);
  const { session } = await json(f, "POST", sendPath, {
    providerId: binding.providerId,
    model: "large-window",
    includeContext: false,
    content: original,
  });
  for (let index = 1; index <= 26; index++) {
    await json(f, "POST", sendPath, {
      sessionId: session.id,
      content: `第 ${index} 条` + "b".repeat(1000),
    });
  }
  assert.equal(requests.length, 27);
  assert.equal(requests.at(-1).messages[1].content, original);
  assert.ok(requests.at(-1).messages.length > 26);

  await json(f, "POST", sendPath, {
    sessionId: session.id,
    model: "small-window",
    content: "用窗口更小的模型继续",
  });
  const batches = requests.slice(27, -1);
  assert.ok(batches.length > 1);
  const summary = batches[0], reply = requests.at(-1);
  const source = requests.slice(0,27).flatMap(({messages}) => [messages.at(-1).content, "收到。"]);
  const compressed = batches.flatMap(({messages}, index) => {
    const input = summaryInput(messages[1].content);
    if (index) assert.equal(input.previousSummary.trim(), "较早约定的摘要。");
    return input.messages.map(m => m.content);
  });
  const retained = reply.messages.slice(1,-1);
  assert.ok(retained.length > 2);
  assert.equal(retained[0].role, "user");
  assert.deepEqual([...compressed, ...retained.map(m => m.content)], source);
  assert.match(summary.messages[0].content, /^You are a context summarization assistant/);
  assert.equal(summary.model, "small-window");
  assert.equal(summaryInput(summary.messages[1].content).messages[0].content, original);
  assert.match(reply.messages[0].content, /较早约定的摘要/);
  assert.ok(reply.messages.some(({ content }) => content.startsWith("第 26 条")));
  assert.equal(reply.max_tokens, 600);
  assert.equal((await json(f, "GET", sessions + "/" + session.id)).messages.length, 56);
});

test("接话复核计划，首轮完整保存，同一请求重试后能接着聊", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls.push(await request.json());
      return completion("你最想先写哪部分？", calls.at(-1));
    },
  });
  await f.setup();
  await addProvider(f);
  const date = "2026-10-13";
  const task = await f.create("today", date, "整理周报", 5);
  const opening = {
    kind: "focus",
    taskId: task.id,
    version: task.version,
    date,
  };
  const input = {
    ...binding,
    content: "先写个提纲",
    requestId: "f".repeat(32),
    opening,
  };
  const send = (body, status) => json(f, "POST", sendPath, body, status);
  const stale = await send(
    { ...input, opening: { ...opening, version: task.version + 1 } },
    409,
  );
  assert.equal(stale.code, "opening_changed");
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM ai_chat_sessions").first()).n,
    0,
  );
  assert.equal(calls.length, 0);
  const first = await send(input);
  const { session, messages } = await json(
    f,
    "GET",
    sessions + "/" + first.session.id,
  );
  assert.equal(session.title, task.title);
  assert.equal(session.space, "mascot");
  assert.equal(session.includeContext, false);
  assert.deepEqual(
    messages.map((m) => m.role),
    ["assistant", "user", "assistant"],
  );
  assert.match(messages[0].content, /整理周报/);
  assert.deepEqual(
    calls[0].messages.slice(-2).map((m) => m.content),
    [messages[0].content, input.content],
  );
  await json(f, "PATCH", "/api/tasks/" + task.id, {
    version: task.version,
    done: true,
  });
  assert.deepEqual(await send(input), first);
  assert.equal(calls.length, 1);
  await send({ ...binding, content: "先写成果", sessionId: session.id });
  assert.deepEqual(
    calls
      .at(-1)
      .messages.slice(-4)
      .map((m) => m.content),
    [...messages.map((m) => m.content), "先写成果"],
  );
  assert.equal(
    (await send({ ...input, requestId: "d".repeat(32) }, 409)).code,
    "opening_changed",
  );
});

test("chat space persists with the session and filters both sides of history pagination", async (t) => {
  const f = await fixture(t, {
    outboundService: async (request) => completion("收到", await request.json()),
  });
  await f.setup();
  await addProvider(f);
  const ordinary = await json(f, "POST", sendPath, {
    ...binding,
    content: "普通问题",
  });
  const mascot = await json(f, "POST", sendPath, {
    ...binding,
    space: "mascot",
    content: "在总览问多云",
  });
  assert.equal(ordinary.session.space, "chat");
  assert.equal(mascot.session.space, "mascot");
  const continued = await json(f, "POST", sendPath, {
    sessionId: mascot.session.id,
    content: "继续聊",
  });
  assert.equal(continued.session.space, "mascot");
  await f.db
    .prepare(
      `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 100)
     INSERT INTO ai_chat_sessions (id,title,space,created_at,updated_at)
     SELECT printf('%024x',n), printf('玩偶对话 %d',n), 'mascot', ?1, ?1 FROM seq`,
    )
    .bind("2026-10-13T01:00:01.000Z")
    .run();
  const first = await json(f, "GET", mascotHistory);
  assert.equal(first.sessions.length, 100);
  assert.ok(first.sessions.every((session) => session.space === "mascot"));
  const next = await json(
    f,
    "GET",
    mascotHistory + "&cursor=" + encodeURIComponent(first.nextCursor),
  );
  assert.deepEqual(
    next.sessions.map(({ id }) => id),
    [mascot.session.id],
  );
  const chat = await json(f, "GET", chatHistory);
  assert.deepEqual(
    chat.sessions.map(({ id }) => id),
    [ordinary.session.id],
  );
  await json(f, "GET", sessions, undefined, 400);
  await json(f, "GET", sessions + "?space=wrong", undefined, 400);
});

test("按计划设定的提前量发起话题，未到点时不能开启提醒对话", async (t) => {
  const f = await fixture(t, {
    outboundService: async () => completion("好。"),
  });
  await f.setup();
  await addProvider(f);
  const date = "2026-10-13";
  const task = await json(
    f,
    "POST",
    "/api/tasks",
    {
      bucket: "week",
      date,
      title: "联系客户",
      reminderTime: "09:15",
      reminderAdvance: 15,
    },
    201,
  );
  const input = {
    ...binding,
    content: "我现在有空",
    opening: { kind: "reminder", taskId: task.id, version: task.version, date },
  };
  await f.now(date + "T00:59:59Z");
  assert.equal(
    (await json(f, "POST", sendPath, input, 409)).code,
    "opening_changed",
  );
  await f.now(date + "T01:00:00Z");
  const { session } = await json(f, "POST", sendPath, input);
  assert.match(
    (await json(f, "GET", sessions + "/" + session.id)).messages[0].content,
    /09:15/,
  );
  const overdue = await json(
    f,
    "POST",
    "/api/tasks",
    {
      bucket: "today",
      date: "2026-10-12",
      title: "已过期",
      reminderDate: date,
      reminderTime: "09:00",
    },
    201,
  );
  const stale = await json(
    f,
    "POST",
    sendPath,
    {
      ...input,
      opening: {
        ...input.opening,
        taskId: overdue.id,
        version: overdue.version,
      },
    },
    409,
  );
  assert.equal(stale.code, "opening_changed");
});

test("Anthropic gets the real opener and failed first replies leave no chat behind", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls.push(await request.json());
      return calls.length === 1
        ? new Response("unavailable", { status: 400 })
        : Response.json({
            content: [{ type: "text", text: "先写第一句吧。" }],
          });
    },
  });
  await f.setup();
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: "native",
    name: "测试",
    protocol: "anthropic",
    baseUrl: "https://native.test",
    apiKey: "fixture-key",
  });
  const date = "2026-10-13";
  const task = await f.create("today", date, "起草邀请", 5);
  const input = {
    providerId: "native",
    model: "claude-sonnet-5-5",
    requestId: "b".repeat(32),
    content: "怎么开头？",
    opening: { kind: "focus", taskId: task.id, version: task.version, date },
  };
  assert.equal((await f.send("POST", sendPath, input)).ok, false);
  assert.equal((await json(f, "GET", mascotHistory)).sessions.length, 0);
  const { session } = await json(f, "POST", sendPath, input);
  const { messages } = await json(f, "GET", sessions + "/" + session.id);
  assert.equal(calls[1].messages[0].role, "user");
  assert.deepEqual(
    calls[1].messages.slice(-2),
    messages.slice(0, 2).map(({ role, content }) => ({ role, content })),
  );
});

test("主动搭话使用供应商的输出预算并接收返回的文案", async (t) => {
  const line = "要是想理一理今天的安排，我在这儿";
  const calls = [];
  const modelLookups = [];
  let modelInfo = { max_tokens: 64000 };
  let redirectLookup = false;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const url = new URL(request.url);
      if (request.method === "GET") {
        modelLookups.push(url.pathname);
        if (redirectLookup && url.pathname.endsWith("/claude-haiku-5-5"))
          return Response.redirect(new URL("/models/renamed", url), 302);
        return Response.json(modelInfo);
      }
      calls.push(await request.json());
      return Response.json(
        url.hostname === "native.test"
          ? { stop_reason: "end_turn", content: [{ type: "text", text: line }] }
          : { choices: [{ finish_reason: "stop", message: { content: line } }] },
      );
    },
  });
  await f.setup();
  await addProvider(f);
  const settingsPath = "/api/assistant/settings";
  await json(f, "PUT", settingsPath, { ...binding, model: "deepseek-flash" });
  const generate = (status = 200) =>
    json(f, "POST", "/api/assistant/small-talk", { scene: "timed" }, status);

  assert.equal((await generate()).text, line);
  assert.deepEqual(calls[0].thinking, { type: "disabled" });
  assert.ok(!Object.hasOwn(calls[0], "max_tokens"));
  assert.ok(!Object.hasOwn(calls[0], "max_completion_tokens"));

  await json(f, "PUT", "/api/settings/llm-providers", {
    id: "native",
    name: "Anthropic 测试供应商",
    protocol: "anthropic",
    baseUrl: "https://native.test/claude/v1/messages",
    apiKey: "fixture-key",
    models: [
      { id: "claude-sonnet-5-5", maxOutputTokens: 32000 },
      { id: "claude-haiku-5-5" },
    ],
  });
  await json(f, "PUT", settingsPath, {
    providerId: "native",
    model: "claude-sonnet-5-5",
  });
  assert.equal((await generate()).text, line);
  assert.equal(calls[1].max_tokens, 32000);
  assert.deepEqual(modelLookups, []);

  await json(f, "PUT", settingsPath, {
    providerId: "native",
    model: "claude-haiku-5-5",
  });
  assert.equal((await generate()).text, line);
  assert.deepEqual(modelLookups, ["/claude/v1/models/claude-haiku-5-5"]);
  assert.equal(calls[2].max_tokens, 64000);

  modelInfo = {};
  assert.equal((await generate(502)).code, "ai_failed");
  assert.equal(calls.length, 3);

  modelLookups.length = 0;
  redirectLookup = true;
  assert.match((await generate(502)).error, /HTTP 302/);
  assert.deepEqual(modelLookups, ["/claude/v1/models/claude-haiku-5-5"]);
  assert.equal(calls.length, 3);
});

test("沉默寡言默认不生成主动搭话，仍能回复提问和预览其他性格", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      return completion("我在。", body);
    },
  });
  await f.setup();
  await addProvider(f);
  const settings = "/api/assistant/settings";
  const smallTalk = "/api/assistant/small-talk";
  await json(f, "PUT", settings, { ...binding, personality: "quiet" });
  for (const scene of ["timed", "operation", "finished"]) {
    await json(f, "POST", smallTalk, { scene }, 400);
  }
  assert.equal(calls.length, 0);
  const reply = await json(f, "POST", sendPath, {
    space: "mascot",
    content: "在吗？",
  });
  assert.equal(reply.assistantMessage.content, "我在。");
  const preview = {
    id: "chatty",
    tuning: { ...personalityTuning("chatty"), voice: "多聊两句" },
  };
  await json(f, "POST", smallTalk, { scene: "timed", preview });
  assert.match(calls[1].messages[0].content, /话痨/);
  assert.equal((await json(f, "GET", settings)).personality, "quiet");
  await json(f, "PUT", settings, { personality: "gentle" });
  await json(f, "POST", smallTalk, { scene: "operation" });
  assert.equal(calls.length, 3);
});

test("没有计划也可以接闲聊，开场与后续回复保存在同一会话", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls.push(await request.json());
      return completion(
        calls.length === 1
          ? "有些老歌隔了很久再听，还是记得第一句。"
          : "哪一句最容易跟着哼出来？",
        calls.at(-1),
      );
    },
  });
  await f.setup();
  await addProvider(f);
  await json(f, "PUT", "/api/assistant/settings", {
    ...binding, personality: "chatty",
  });
  const opening = await json(f, "POST", "/api/assistant/small-talk", {
    scene: "timed", recent: ["刚刚聊过午休。"],
  });
  assert.match(calls[0].messages[0].content, /话痨/);
  assert.match(calls[0].messages[1].content, /刚刚聊过午休/);
  const input = {
    ...binding,
    content: "我最近在循环一首老歌",
    requestId: "8".repeat(32),
  };
  const send = (body, status) => json(f, "POST", sendPath, body, status);
  await send(
    { ...input, opening: { ...opening, text: "换成未经生成的文案" } },
    400,
  );
  assert.equal((await json(f, "GET", mascotHistory)).sessions.length, 0);
  const first = await send({
    ...input,
    opening,
  });
  const { session, messages } = await json(
    f,
    "GET",
    sessions + "/" + first.session.id,
  );
  assert.equal(session.title, "随口聊聊");
  assert.equal(session.includeContext, false);
  assert.deepEqual(
    messages.map((m) => m.role),
    ["assistant", "user", "assistant"],
  );
  assert.equal(messages[0].content, opening.text);
  assert.match(calls[1].messages[0].content, /主动发起的闲聊/);
  assert.deepEqual(
    calls[1].messages.slice(-2).map((m) => m.content),
    [messages[0].content, input.content],
  );
  await send({ ...binding, sessionId: session.id, content: "副歌那句" });
  assert.deepEqual(
    calls[2].messages.slice(-4).map((m) => m.content),
    [...messages.map((m) => m.content), "副歌那句"],
  );
});

test("性格随设置保存，续聊使用新语气并保留看到的原始开场", async (t) => {
  const prompts = [];
  const f = await fixture(t, {
    outboundService: async (req) => {
      const body = await req.json();
      prompts.push(body.messages);
      return completion("好。", body);
    },
  });
  await f.setup();
  const path = "/api/assistant/settings";
  const old = { providerId: "", model: "" };
  await f.db
    .prepare(
      "INSERT OR REPLACE INTO settings(key,value,updated_at) VALUES('mascot_chat_settings',?,?)",
    )
    .bind(JSON.stringify({ ...old, persona: "quit_coach" }), new Date().toISOString())
    .run();
  assert.deepEqual(await json(f, "GET", path), {
    ...old,
    personality: "easygoing",
  });
  await json(f, "PUT", path, { ...old, personality: "chatty" });
  const value = await f.db
    .prepare("SELECT value FROM settings WHERE key = 'mascot_chat_settings'")
    .first("value");
  assert.ok(!Object.hasOwn(JSON.parse(value), "persona"));
  await json(f, "PUT", path, { ...old, personality: "toString" }, 400);
  assert.equal((await json(f, "PUT", path, old)).personality, "chatty");
  await addProvider(f);
  const send = (body) => json(f, "POST", sendPath, { ...binding, ...body });
  await json(f, "PUT", path, binding);
  const opening = await json(f, "POST", "/api/assistant/small-talk", {
    scene: "welcome",
  });
  assert.match(prompts.shift()[0].content, /话痨/);
  const first = await send({ content: "讲讲今天的事", opening });
  assert.equal(first.session.title, "打个招呼");
  assert.match(prompts[0][0].content, /聊天性格是「话痨」/);
  assert.equal(prompts[0].at(-2).content, opening.text);
  await json(f, "PUT", path, { ...old, personality: "quiet" });
  await send({ sessionId: first.session.id, content: "然后呢" });
  assert.match(prompts[1][0].content, /聊天性格是「沉默寡言」/);
  assert.match(prompts[1][0].content, /通用助手/);
  assert.equal(prompts[1][1].content, opening.text);
  await send({ content: "好", opening });
  assert.equal(prompts[2].at(-2).content, opening.text);
  assert.match(prompts[2][0].content, /沉默寡言/);
  for (const invalid of [
    { kind: "smallTalk", lineId: "welcome" },
    { ...opening, text: "替换生成的问候" },
    { ...opening, scene: "timed" },
  ]) {
    await json(f, "POST", sendPath, {
      ...binding,
      content: "你好",
      opening: invalid,
    }, 400);
  }
});

test("the general mascot filters unsolicited smoking advice before compaction and when reusing a summary", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body.messages);
      if (body.messages[0].content.startsWith("You are a context summarization assistant")) {
        const input = summaryInput(body.messages[1].content);
        return completion(
          input.messages.some((m) => m.content.includes("聊聊戒烟"))
            ? "会议在三点。聊聊戒烟。"
            : "会议在三点。",
        );
      }
      return completion("会议在三点。顺便聊聊戒烟吗？", body);
    },
  });
  await f.setup();
  await addProvider(f, {inputTokenLimit: 6000});
  await json(f, "PUT", "/api/assistant/settings", binding);
  const turn = {
    content: "会议是什么时间？",
    space: "mascot",
    includeContext: false,
  };
  const { session } = await json(f, "POST", sendPath, turn);
  assert.equal(session.persona, "general");
  const insert = f.db.prepare(
    "INSERT INTO ai_chat_messages (id,session_id,role,content,model,created_at) VALUES (?,?,?,?,?,?)",
  );
  const addTurns = (prefix) =>
    f.db.batch(
      Array.from({ length: 24 }, (_, i) =>
        insert.bind(
          prefix + i,
          session.id,
          i % 2 ? "assistant" : "user",
          ("会议细节" + i).padEnd(680, "x"),
          i % 2 ? binding.model : "",
          "2026-10-13T01:00:01Z",
        ),
      ),
    );
  await addTurns("extra");
  await json(f, "POST", sendPath, turn);
  const compact = summaryInput(calls.at(-2)[1].content);
  assert.equal(compact.messages[1].content, "会议在三点。");
  assert.doesNotMatch(calls.at(-1)[0].content, /聊聊戒烟/);
  const saved = await json(f, "GET", sessions + "/" + session.id);
  assert.match(saved.messages[1].content, /聊聊戒烟/);
  const restoreOldSummary = () =>
    f.db
      .prepare("UPDATE ai_chat_sessions SET context_summary = ? WHERE id=?")
      .bind("会议在三点。助手建议聊聊戒烟。", session.id)
      .run();
  await restoreOldSummary();
  await json(f, "POST", sendPath, turn);
  const prompt = calls.at(-1)[0].content;
  assert.match(prompt, /会议在三点/);
  assert.doesNotMatch(prompt, /聊聊戒烟/);
  await addTurns("neutral");
  await json(f, "POST", sendPath, turn);
  assert.equal(
    summaryInput(calls.at(-2)[1].content).previousSummary,
    "会议在三点。",
  );
  await restoreOldSummary();
  await json(f, "POST", sendPath, { ...turn, content: "我想聊聊戒烟" });
  assert.match(calls.at(-1)[0].content, /助手建议聊聊戒烟/);
  await addTurns("later");
  await json(f, "POST", sendPath, turn);
  const next = summaryInput(calls.at(-2)[1].content);
  assert.ok(
    next.messages.some(
      (m) => m.role === "user" && m.content === "我想聊聊戒烟",
    ),
  );
  assert.match(calls.at(-1)[0].content, /聊聊戒烟/);
  await json(f, "POST", sendPath, turn);
  assert.match(calls.at(-1)[0].content, /聊聊戒烟/);
});

test("DSH summary requests respect the input limit even for a single long message", async (t) => {
  const requests = [];
  const quoteText = '"'.repeat(9000);
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body.messages);
      return completion(requests.length === 1 ? quoteText : "好。", body);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const limit = 1600;
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试模型",
    protocol: "openai",
    baseUrl: "https://chat.test/v1",
    defaultModel: binding.model,
    apiKey: "fixture",
    models: [{ id: binding.model, inputTokenLimit: limit }],
  });
  const { session } = await json(f, "POST", sendPath, {
    ...binding,
    includeContext: false,
    content: "举个例子。",
  });
  await json(f, "POST", sendPath, { sessionId: session.id, content: "继续。" });
  const fragments = requests.slice(1, -1).flatMap((messages) => {
    assert.match(messages[0].content, /^You are a context summarization assistant/);
    return summaryInput(messages[1].content).messages;
  });
  assert.ok(fragments.length > 2);
  assert.equal(fragments[0].content, "举个例子。");
  assert.equal(fragments.slice(1).map(m => m.content).join(""), quoteText);
  for (const messages of requests) {
    const total = messages.reduce((n, m) => n + messageTokens(m.content), 64);
    assert.ok(total <= limit, `estimated ${total} exceeds ${limit}`);
  }
  assert.equal(requests.at(-1).at(-1).content, "继续。");
  assert.equal(
    (await json(f, "GET", sessions + "/" + session.id)).messages[1].content,
    quoteText,
  );
});

test("only matching official models get a display window from Pi when the provider omitted it", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const path = "/api/settings/llm-providers";
  const provider = {
    id: "deepseek",
    name: "DeepSeek",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-flash",
    models: [
      { id: "deepseek-flash" },
      { id: "deepseek-v4-pro", contextWindow: 32_000 },
      { id: "unknown" },
    ],
  };
  await json(f, "PUT", path, provider);
  const [flash, pro, unknown] = (await json(f, "GET", path)).providers[0]
    .models;
  assert.equal(flash.catalogContextWindow, 1_000_000);
  assert.equal(flash.contextWindow, undefined);
  assert.deepEqual(pro, provider.models[1]);
  assert.deepEqual(unknown, provider.models[2]);
  const proxy = await json(f, "PUT", path, {
    ...provider,
    baseUrl: "https://proxy.test",
  });
  assert.deepEqual(proxy.provider.models, provider.models);
});

test("OpenAI 兼容接口的 JSON 和流式文本块按顺序拼接，保留 choice 用量", async (t) => {
  const f = await fixture(t, {
    outboundService: async (request) => {
      const { stream } = await request.json();
      const content = [
        { type: "text", text: "甲" },
        { type: "other", text: "忽略" },
        { type: "text", text: "乙" },
      ];
      const usage = { prompt_tokens: 100, completion_tokens: 30 };
      if (!stream) return Response.json({ choices: [{ message: { content }, usage }] });
      const frames = [
        { choices: [{ delta: { content } }] },
        { choices: [{ delta: {}, finish_reason: "stop", usage }] },
      ];
      return new Response(
        frames.map((frame) => "data: " + JSON.stringify(frame) + "\n\n").join("") + "data: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  const turn = { ...binding, content: "继续", includeContext: false };
  const results = [await json(f, "POST", sendPath, turn)];
  for (const includeContext of [false, true]) {
    const response = await f.send("POST", sendPath, { ...turn, includeContext }, {
      Accept: "application/x-ndjson",
    });
    const events = await Array.fromAsync(chatEvents(response));
    assert.deepEqual(events.filter((e) => e.type === "delta").map((e) => e.text), ["甲乙"]);
    results.push(events.at(-1).result);
  }
  for (const { assistantMessage } of results) {
    assert.equal(assistantMessage.content, "甲乙");
    assert.equal(assistantMessage.usage.contextTokens, 130);
    assert.equal(assistantMessage.usage.turn.totalTokens, 130);
  }
});

test("自建 Anthropic 供应商保留 JSON 和 SSE 工具参数，思考不额外占用回复和标题预算", async (t) => {
  const calls = [];
  let mode;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      if (calls.length === 1) {
        const [{ path }] = JSON.parse(body.messages.at(-1).content.split("附件清单：")[1]);
        const tool = { type: "tool_use", name: "read", id: "call_1", input: { path, offset: 2 } };
        if (mode === "json") return Response.json({ content: [tool], stop_reason: "tool_use" });
        // Real deltas take precedence over an initial snapshot.
        const input = mode === "start" ? tool.input : mode === "both" ? { path, offset: 1 } : {};
        const parts = mode === "start" ? [] : ['{"path":' + JSON.stringify(path), ',"offset":2}'];
        const frames = [
          { type: "message_start", message: { usage: { input_tokens: 40 } } },
          { type: "content_block_start", index: 0, content_block: { ...tool, input } },
          ...parts.map((partial_json) => ({
            type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json },
          })),
          { type: "content_block_stop", index: 0 },
          { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 10 } },
          { type: "message_stop" },
        ];
        return new Response(
          frames.map((frame) => "event: " + frame.type + "\ndata: " + JSON.stringify(frame) + "\n\n").join(""),
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }
      return Response.json({ content: [{ type: "text", text: "收到" }] });
    },
  });
  await f.setup();
  const model = "claude-sonnet-5-5";
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: "native", name: "Native", protocol: "anthropic", apiKey: "fixture-key",
    baseUrl: "https://native.local.test", models: [{ id: model, contextWindow: 4096, maxOutputTokens: 600 }],
  });
  for (mode of ["json", "delta", "start", "both"]) {
    calls.length = 0;
    await json(f, "POST", sendPath, {
      providerId: "native", model, includeContext: false, content: "读取第二行",
      attachments: [{ name: "记录.txt", text: "第一行\n周五预算 800" }],
    });
    assert.deepEqual(calls.map((body) => body.max_tokens), [600, 600, 96]);
    for (const body of calls) assert.equal(body.thinking.type, "adaptive");
    assert.equal(calls[1].messages.at(-1).content[0].content, "2: 周五预算 800", mode);
  }
});

test("纯文本协议保留空回复的结束原因和用量，区分静默超限和正常空回复", async (t) => {
  let calls = 0;
  let scenario;
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls++;
      const { stream } = await request.json();
      const { reason, input } = scenario;
      const usage = { prompt_tokens: input, completion_tokens: 0 };
      const choice = { finish_reason: reason, message: { content: "" } };
      if (!stream) return Response.json({ choices: [choice], usage });
      const frames = [
        { choices: [{ delta: {}, finish_reason: reason }] },
        { choices: [], usage },
      ];
      return new Response(
        frames.map((frame) => "data: " + JSON.stringify(frame) + "\n\n").join("") + "data: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await f.setup();
  await addProvider(f, { contextWindow: 8000 });
  await disableChatTitles(f);
  const turn = { ...binding, content: "继续", includeContext: false };
  for (scenario of [
    { reason: "stop", input: 8100, code: "ai_failed", error: /上下文已超限/ },
    { reason: "length", input: 8000, code: "ai_failed", error: /上下文已超限/ },
    { reason: "stop", input: 100, code: "ai_empty", error: /有效文本/ },
    { reason: "length", input: 100, code: "ai_empty", error: /输出上限/ },
  ]) {
    const jsonResult = await json(f, "POST", sendPath, turn, 400);
    const stream = await f.send("POST", sendPath, turn, { Accept: "application/x-ndjson" });
    // The direct route sends HTTP errors until it publishes the first delta.
    assert.equal(stream.status, 400);
    for (const result of [jsonResult, await stream.json()]) {
      assert.equal(result.code, scenario.code);
      assert.match(result.error, scenario.error);
    }
  }
  assert.equal(calls, 8);
});

test("Anthropic 文本请求保留 max_tokens 和分帧用量，零输出满窗不误报空回复", async (t) => {
  const modes = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const { stream } = await request.json();
      modes.push(Boolean(stream));
      const usage = { input_tokens: 8000, output_tokens: 0 };
      if (!stream) return Response.json({ content: [], stop_reason: "max_tokens", usage });
      const frames = [
        { type: "message_start", message: { usage: { input_tokens: 8000 } } },
        { type: "message_delta", delta: { stop_reason: "max_tokens" }, usage: { output_tokens: 0 } },
        { type: "message_stop" },
      ];
      return new Response(
        frames.map((frame) => "event: " + frame.type + "\ndata: " + JSON.stringify(frame) + "\n\n").join(""),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await f.setup();
  await disableChatTitles(f);
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: "native", name: "Native", protocol: "anthropic", apiKey: "fixture-key",
    baseUrl: "https://native.local.test", models: [{ id: "claude-test", contextWindow: 8000 }],
  });
  const turn = { providerId: "native", model: "claude-test", content: "继续", includeContext: false };
  for (const Accept of ["application/json", "application/x-ndjson"]) {
    const response = await f.send("POST", sendPath, turn, { Accept });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /上下文已超限/);
  }
  assert.deepEqual(modes, [false, true]);
});

test("已有正文的静默溢出返回明确错误，不重发也不保存部分回答", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls++;
      return completion("部分回答", await request.json(), [], {
        prompt_tokens: 9000, completion_tokens: 5, total_tokens: 9005,
      });
    },
  });
  await f.setup();
  await addProvider(f, { contextWindow: 8000 });
  await disableChatTitles(f);
  const result = await json(f, "POST", sendPath, {
    ...binding, content: "继续", includeContext: false,
  }, 400);
  assert.equal(result.code, "ai_failed");
  assert.match(result.error, /上下文已超限/);
  assert.equal(calls, 1);
  assert.equal(await f.db.prepare("SELECT count(*) FROM ai_chat_messages").first("count(*)"), 0);
});

test("模型 HTTP 200 错误保留完整错误信封，只遮盖凭证和回显的提问", async (t) => {
  const failures = [];
  const content = "仅供测试的私人问题";
  const f = await fixture(t, {
    handleStructuredLogs({ level, message }) {
      if (level === "error") failures.push(message);
    },
    outboundService: () => Response.json({
      request_id: "provider-quota-42",
      error: {
        code: "insufficient_quota",
        type: "billing_error",
        message: "Your account has insufficient balance.",
        detail: "Account fixture-key rejected: " + content,
        token: "private-token",
      },
    }),
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  const result = await json(f, "POST", sendPath, { ...binding, content }, 400);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /upstreamStatus\W+200/);
  assert.match(failures[0], /upstreamRequestId\W+provider-quota-42/);
  assert.match(failures[0], /upstreamBody.*insufficient_quota.*billing_error.*Your account has insufficient balance\./);
  assert.doesNotMatch(failures[0], /fixture-key|private-token|仅供测试的私人问题/);
  assert.doesNotMatch(JSON.stringify(result), /fixture-key|private-token|insufficient_quota|balance/);
});

test("上下文溢出后压缩并重试一次，失败、限流和部分输出不推进摘要", async (t) => {
  let mode = "initial";
  const calls = [];
  const overflow = {
    error: {
      code: "context_length_exceeded",
      message: "Input exceeded 8192 tokens for fixture-key",
      token: "private-provider-detail",
    },
  };
  const failures = [];
  const f = await fixture(t, {
    handleStructuredLogs({ level, message }) {
      if (level === "error" || level === "warn") failures.push(message);
    },
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      if (mode === "initial") return completion("已记录", body);
      if (body.messages[0].content.startsWith("You are a context summarization assistant")) {
        if (mode === "summary-failure") return new Response(null, { status: 503 });
        return completion("保留旧约定", body);
      }
      if (mode === "rate") return Response.json(overflow, {
        status: 429, headers: { "request-id": "upstream-rate-429" },
      });
      if (mode === "json" && calls.length === 1) return Response.json(overflow);
      if (mode === "partial" || (mode === "stream" && calls.length === 1)) {
        const prefix = mode === "partial" ? 'data: {"choices":[{"delta":{"content":"前半段"}}]}\n\n' : "";
        return new Response(prefix + "data: " + JSON.stringify(overflow) + "\n\n", {
          headers: { "Content-Type": "text/event-stream", "x-request-id": "upstream-stream-200" },
        });
      }
      if (mode === "always" || calls.length === 1)
        return Response.json(overflow, { status: 400 });
      return completion("继续回答", body);
    },
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  const { session } = await json(f, "POST", sendPath, {
    ...binding, content: "旧约定".repeat(200), includeContext: false,
  });
  const turn = { sessionId: session.id, content: "继续" };
  const read = () => f.db.prepare("SELECT compacted_through AS boundary, context_summary AS summary FROM ai_chat_sessions WHERE id=?").bind(session.id).first();
  const stream = async () => Array.fromAsync(chatEvents(await f.send("POST", sendPath, turn, {
    Accept: "application/x-ndjson",
  })));
  for (const [scenario, count] of [["rate", 1], ["partial", 1], ["summary-failure", 2], ["always", 3]]) {
    mode = scenario;
    calls.length = 0;
    failures.length = 0;
    const result = mode === "partial" ? (await stream()).at(-1) : await json(f, "POST", sendPath, turn, 400);
    assert.doesNotMatch(JSON.stringify(result), /Input exceeded|private-provider-detail|fixture-key/, scenario);
    // Miniflare may deliver structured logs after the response body closes.
    await vi.waitFor(() => {
      assert.ok(failures.some((entry) => entry.includes("api.request_failed")), scenario);
      if (scenario === "summary-failure")
        assert.ok(failures.some((entry) => entry.includes("chat.summary_failed")), scenario);
    });
    assert.doesNotMatch(failures.join("\n"), /private-provider-detail|旧约定|fixture-key|前半段/, scenario);
    if (scenario !== "summary-failure") {
      assert.match(failures.join("\n"), /Input exceeded 8192 tokens/, scenario);
      assert.match(failures.join("\n"), /context_length_exceeded/, scenario);
    }
    if (scenario === "partial") assert.match(failures[0], /upstream-stream-200/);
    if (scenario === "rate") {
      assert.equal(failures.length, 1);
      assert.match(failures[0], /api\.request_failed/);
      assert.match(failures[0], /upstreamStatus\W+429\b/);
      assert.match(failures[0], /upstream-rate-429/);
    }
    if (scenario === "summary-failure") {
      const summaries = failures.filter((entry) => entry.includes("chat.summary_failed"));
      assert.equal(summaries.length, 1);
      assert.match(summaries[0], /upstreamStatus\W+503\b/);
      assert.ok(summaries[0].includes(session.id));
    }
    assert.equal(calls.length, count, scenario);
    assert.deepEqual(await read(), { boundary: "", summary: "" });
    assert.equal((await json(f, "GET", sessions + "/" + session.id)).messages.length, 2);
  }
  mode = "stream";
  calls.length = 0;
  const events = await stream();
  assert.equal(events.at(-1).type, "done");
  assert.equal(events.filter(e => e.type === "delta").map(e => e.text).join(""), "继续回答");
  assert.equal(calls.length, 3);
  assert.equal(summaryInput(calls[1].messages[1].content).messages.length, 2);
  assert.match(calls[2].messages[0].content, /保留旧约定/);
  assert.equal(calls[2].messages.length, 2);
  assert.deepEqual(calls[2].messages.at(-1), { role: "user", content: "继续" });
  assert.equal((await read()).summary, "保留旧约定");
  const { runs } = await json(f, "GET", sessions + "/" + session.id + "/trajectory");
  assert.doesNotMatch(JSON.stringify(runs), /Input exceeded|private-provider-detail|fixture-key/);
  const records = runs.find(r => r.id === events.at(-1).result.assistantMessage.id).records;
  assert.match(records.find(r => r.kind === "compacted").compaction.trigger, /溢出/);
  assert.equal(records.filter(r => r.kind === "user").length, 1);
  assert.deepEqual(records.filter(r => r.kind === "message").map(r => r.state), ["failed", "complete"]);
  // A gateway may carry the overflow code only in an HTTP 200 JSON error.
  mode = "json";
  calls.length = 0;
  const result = await json(f, "POST", sendPath, turn);
  assert.equal(result.assistantMessage.content, "继续回答");
  assert.equal(calls.length, 3);
  assert.equal(summaryInput(calls[1].messages[1].content).previousSummary, "保留旧约定");
});

test("预防压缩后仍收到 HTTP 413，继续合并本轮摘要且只提交最终边界", async (t) => {
  const summaries = [];
  let replies = 0;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      if (body.messages[0].content.startsWith("You are a context summarization assistant")) {
        summaries.push(summaryInput(body.messages[1].content));
        return completion("阶段摘要" + summaries.length);
      }
      replies++;
      if (replies === 2) return new Response(null, { status: 413 });
      return completion("收到", body);
    },
  });
  await f.setup();
  await addProvider(f, {inputTokenLimit: 6000});
  await disableChatTitles(f);
  const { session } = await json(f, "POST", sendPath, {
    ...binding, persona: "quit_coach", content: "第一轮", includeContext: false,
  });
  const insert = f.db.prepare(
    "INSERT INTO ai_chat_messages (id, session_id, role, content, model, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  await f.db.batch(Array.from({ length: 24 }, (_, i) =>
    insert.bind("extra" + i, session.id, i % 2 ? "assistant" : "user",
      ("消息" + String(i).padStart(2, "0")).padEnd(680, "x"), i % 2 ? binding.model : "", "2026-10-13T01:00:01Z"),
  ));
  await json(f, "POST", sendPath, { sessionId: session.id, content: "新问题" });
  assert.equal(replies, 3);
  assert.equal(summaries.length, 2);
  assert.equal(summaries[1].previousSummary, "阶段摘要1");
  assert.match(summaries[1].messages[0].content, /^消息06/);
  assert.equal(summaries[1].messages.length, 18);
  const saved = await f.db.prepare("SELECT context_summary, compacted_through FROM ai_chat_sessions WHERE id=?").bind(session.id).first();
  assert.deepEqual(saved, { context_summary: "阶段摘要2", compacted_through: "extra23" });
});

test("实际窗口小于配置时，应急摘要也分批处理超长单轮", async (t) => {
  const batches = [];
  const original = "约定".repeat(1800);
  let status;
  let active = false;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      if (!active) return completion("已记录", body);
      const tokens = body.messages.reduce((sum, m) => sum + messageTokens(m.content), 64);
      if (tokens > 2600) {
        const error = status === 400 ? { message: "prompt is too long" }
          : { code: "context_length_exceeded", message: "detail" };
        return Response.json({ error }, { status });
      }
      if (body.messages[0].content.startsWith("You are a context summarization assistant")) {
        batches.push(summaryInput(body.messages[1].content));
        return completion("摘要" + batches.length);
      }
      return completion("答复", body);
    },
  });
  await f.setup();
  await addProvider(f);
  await disableChatTitles(f);
  for (status of [400, 200]) {
    batches.length = 0;
    active = false;
    const { session } = await json(f, "POST", sendPath, {
      ...binding, content: original, includeContext: false,
    });
    active = true;
    const result = await json(f, "POST", sendPath, { sessionId: session.id, content: "继续" });
    assert.equal(result.assistantMessage.content, "答复");
    assert.ok(batches.length > 1);
    assert.equal(batches[1].previousSummary, "摘要1");
    assert.equal(batches.flatMap(b => b.messages).map(m => m.content).join(""), original + "已记录");
  }
});
