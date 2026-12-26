import assert from "node:assert/strict";
import { test } from "node:test";
import { completion } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

const path = "/api/assistant/default-models";
const settings = "/api/assistant/settings";
const tools = "/api/chat/tools";
const advice = "/api/settings/advice";
const providers = "/api/settings/llm-providers";
const clear = { providerId: "", model: "" };
const model = (id) => ({ providerId: "test", model: id });
const title = (result) =>
  result.tools.find((tool) => tool.name === "generate_title");

async function workspace(t) {
  const f = await fixture(t, {
    outboundService: async (request) =>
      completion("回复", await request.json()),
  });
  async function json(method, url, body, status = 200) {
    const response = await f.send(method, url, body);
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  const provider = (id) =>
    json("PUT", providers, {
      id,
      name: id,
      protocol: "openai",
      baseUrl: "https://models.test/v1",
      apiKey: "test-secret",
      defaultModel: "text",
      models: [{ id: "tts-1", kind: "speech" }],
    });
  const read = async () => ({
    settings: await json("GET", settings),
    tools: (await json("GET", tools)).tools,
    advice: await json("GET", advice),
  });
  const apply = (binding, targets, status) =>
    json("PUT", path, { ...binding, targets }, status);
  await json("PUT", path, { ...clear, targets: "all" }, 401);
  await f.setup();
  await provider("test");
  return { f, json, read, provider, apply };
}

test("更换或清除全局模型时移除独立绑定，保留开关、提示词、语音、任务和对话", async (t) => {
  const { json, read, apply } = await workspace(t);
  const old = model("old");
  const next = model("new");
  const chatFeatures = [
    "chat",
    "mascot",
    "board",
    "smallTalk",
    "scheduled",
    "diary",
    "side",
    "compaction",
  ];
  const featureModels = Object.fromEntries(
    chatFeatures.map((name) => [name, old]),
  );
  const preserved = {
    mascotMemory: "偏好短句",
    careEnabled: true,
    mascotPersona: "general",
  };
  await json("PUT", settings, { ...old, ...preserved, featureModels });
  await json("PATCH", tools, { name: "generate_title", mode: "off" });
  await json("PATCH", tools, {
    name: "generate_title",
    prompt: "写一句短标题",
  });
  await json("PATCH", tools, { name: "read_plans", mode: "off" });
  await json("PUT", advice, { enabled: true, ...old });
  const speech = "/api/assistant/speech/settings";
  const voice = await json("PUT", speech, {
    ...model("tts-1"),
    voice: "alloy",
  });
  const tasks = "/api/scheduled-tasks";
  await json(
    "POST",
    tasks,
    {
      ...old,
      prompt: "早间问候",
      schedule: { repeat: "daily", time: "09:30" },
    },
    201,
  );
  const priorTasks = await json("GET", tasks);
  const chat = await json("POST", "/api/chat/send", { content: "开始对话" });
  const before = await read();
  await json("PATCH", tools, { name: "generate_title", ...old });
  const saved = await apply(next, "all");
  assert.deepEqual(saved.settings, {
    ...before.settings,
    ...next,
    featureModels: {},
  });
  assert.deepEqual(saved.advice, { enabled: true, ...clear });
  assert.deepEqual(saved.tools, before.tools);
  assert.deepEqual(saved, await read());
  await apply(old, [...chatFeatures, "title", "advice"]);
  const cleared = await apply(clear, "all");
  assert.deepEqual(cleared.settings, {
    ...before.settings,
    ...clear,
    featureModels: {},
  });
  assert.deepEqual(cleared.tools, before.tools);
  assert.deepEqual(cleared.advice, saved.advice);
  assert.deepEqual(cleared, await read());
  assert.deepEqual(await json("GET", speech), voice);
  assert.deepEqual(await json("GET", tasks), priorTasks);
  const history = await json("GET", "/api/chat/sessions/" + chat.session.id);
  assert.equal(history.session.model, old.model);
  assert.deepEqual(
    history.messages.map((m) => m.content),
    ["开始对话", "回复"],
  );
});

test("自定义仅覆盖选中项，保留失效绑定和全局模型，关闭的功能也能更改绑定", async (t) => {
  const { json, provider, apply, read } = await workspace(t);
  const global = model("global");
  const next = model("chosen");
  await provider("removed");
  const stale = { providerId: "removed", model: "old" };
  await json("PUT", settings, {
    ...global,
    featureModels: { mascot: stale, compaction: stale },
  });
  await json("DELETE", providers + "/removed");
  await json("PATCH", tools, { name: "generate_title", mode: "off" });
  const before = await read();
  const targets = [
    "chat",
    "board",
    "scheduled",
    "diary",
    "smallTalk",
    "side",
    "title",
    "advice",
  ];
  const saved = await apply(next, targets);
  assert.deepEqual(saved.settings, {
    ...before.settings,
    featureModels: {
      ...before.settings.featureModels,
      chat: next,
      board: next,
      scheduled: next,
      diary: next,
      smallTalk: next,
      side: next,
    },
  });
  assert.deepEqual(saved.advice, { enabled: false, ...next });
  assert.deepEqual(title(saved), { ...title(before), binding: next });
  assert.deepEqual(await read(), saved);
  const changed = await apply(clear, ["chat", "title", "side"]);
  assert.equal(changed.settings.model, global.model);
  assert.equal(changed.settings.featureModels.chat, undefined);
  assert.equal(changed.settings.featureModels.side, undefined);
  assert.deepEqual(changed.advice, saved.advice);
  assert.deepEqual(changed.tools, before.tools);
  assert.deepEqual(await apply(clear, targets), before);

  const everyTarget = await apply(next, [...targets, "mascot", "compaction"]);
  assert.deepEqual(everyTarget.settings, {
    ...saved.settings,
    featureModels: {
      ...saved.settings.featureModels,
      mascot: next,
      compaction: next,
    },
  });
  assert.deepEqual(everyTarget.advice, saved.advice);
  assert.deepEqual(everyTarget.tools, saved.tools);
});

test("重新设置同一全局模型移除独立绑定并保留思考强度，换模型时才清除", async (t) => {
  const { f, read, apply } = await workspace(t);
  const current = model("first");
  await apply(current, "all");
  await f.db
    .prepare(
      `UPDATE settings SET value = json_set(value, '$.agentReasoningEffort', 'high')
       WHERE key = 'mascot_chat_settings'`,
    )
    .run();
  const custom = await apply(model("other"), [
    "chat",
    "side",
    "compaction",
    "title",
    "advice",
  ]);
  assert.equal(custom.settings.agentReasoningEffort, "high");
  const same = await apply(current, "all");
  assert.deepEqual(same.settings, { ...custom.settings, featureModels: {} });
  assert.equal(title(same).binding, undefined);
  assert.deepEqual(same.advice, { enabled: false, ...clear });
  assert.deepEqual(await read(), same);
  const changed = await apply(model("other"), "all");
  assert.equal(changed.settings.agentReasoningEffort, undefined);
});

test("校验必填绑定、文本模型和非空的有效目标，拒绝非法提交且不改配置", async (t) => {
  const { apply, read } = await workspace(t);
  const saved = await apply(model("first"), ["title"]);
  assert.deepEqual(saved, await read());
  for (const targets of [
    undefined,
    null,
    "chat",
    [],
    ["chat", "chat"],
    ["chat", "speech"],
    ["all"],
    [42],
  ])
    await apply(model("other"), targets, 400);
  for (const binding of [
    {},
    { model: "" },
    { providerId: "" },
    { ...clear, model: null },
    { ...clear, providerId: "test" },
    { ...clear, model: "text" },
    { providerId: "unknown", model: "text" },
    model("bad name"),
    model("tts-1"),
    { ...model("text"), enabled: true },
  ])
    await apply(binding, "all", 400);
  assert.deepEqual(await read(), saved);
});

test("批量更新最后一项失败时，D1 回滚已写入的聊天和标题模型", async (t) => {
  const { f, read, apply } = await workspace(t);
  await apply(model("old"), "all");
  const before = await apply(model("other"), ["side", "title", "advice"]);
  await f.db
    .prepare(
      "CREATE TRIGGER reject_advice BEFORE UPDATE ON settings WHEN NEW.key='quit_advice_settings' BEGIN SELECT RAISE(ABORT,'fixture'); END",
    )
    .run();
  await apply(model("new"), "all", 500);
  assert.deepEqual(await read(), before);
  const onlyChat = await apply(model("new"), ["chat"]);
  assert.deepEqual(onlyChat.settings.featureModels.chat, model("new"));
  assert.deepEqual(onlyChat.advice, before.advice);
});
