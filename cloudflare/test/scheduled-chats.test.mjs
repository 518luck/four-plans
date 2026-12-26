import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { completion } from "./chat-fixture.mjs";
import { applyMigration, fixture, origin } from "./fixture.mjs";

const path = "/api/scheduled-tasks";
const template = {
  name: "  早间计划  ",
  prompt: "整理今天的计划",
  providerId: "test",
  model: "gpt-5.4",
  reasoningEffort: "xhigh",
  newChat: false,
  notification: "important",
  schedule: { repeat: "daily", time: "09:15" },
};

async function scheduler(t, answer = () => "今天先写周报。") {
  const calls = [];
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      const result = await answer(body);
      return typeof result === "string" ? completion(result, body) : result;
    },
  });
  async function json(method, url, data, status = 200) {
    const response = await f.send(method, url, data);
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? undefined : response.json();
  }
  async function setup() {
    await f.setup();
    await json("PUT", "/api/settings/llm-providers", {
      id: template.providerId,
      name: "测试供应商",
      protocol: "openai",
      baseUrl: "https://chat.test/v1",
      apiKey: "test-key",
      defaultModel: "chat-model",
      models: [{ id: template.model }],
    });
  }
  async function tick() {
    const r = await f.mf.dispatchFetch(origin + "/cdn-cgi/local/scheduled");
    assert.equal(r.status, 200, await r.text());
  }
  return {
    f,
    json,
    setup,
    tick,
    calls,
    create: (changes = {}) =>
      json("POST", path, { ...template, ...changes }, 201),
    list: () => json("GET", path),
    history: (id) => json("GET", `${path}/${id}/runs`),
    run: (id) => json("POST", `${path}/${id}/run`, {}),
    notices: () => json("POST", path + "/notifications", {}),
  };
}

test("a scheduled follow-up cannot run tools while the same session is busy", async (t) => {
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  const { setup, run, history, create, json, calls } = await scheduler(
    t,
    async (body) => {
      if (body.messages.at(-1).content === "进行中") {
        started.resolve();
        await gate.promise;
      }
      return "ok";
    },
  );
  await setup();
  const task = await create();
  await run(task.id);
  const [{ sessionId }] = (await history(task.id)).runs;
  const pending = json("POST", "/api/chat/send", {
    sessionId,
    content: "进行中",
  });
  try {
    await started.promise;
    await run(task.id);
    const [failure] = (await history(task.id)).runs;
    assert.equal(failure.status, "failed");
    assert.match(failure.error, /正在生成/);
    assert.equal(calls.length, 2);
  } finally {
    gate.resolve();
    await pending;
  }
});

test("scheduled chat migration preserves existing messages and diary schedules", async (t) => {
  const f = await fixture(t, {}, 39);
  await f.setup();
  const diary = { enabled: true, time: "13:45" };
  assert.equal(
    (await f.send("PUT", path + "/mascot-diary", diary)).status,
    200,
  );
  await f.db
    .prepare(
      "INSERT INTO ai_chat_sessions(id, title, created_at, updated_at) VALUES ('old', '之前的聊天', '2026', '2026')",
    )
    .run();
  await f.db
    .prepare(
      "INSERT INTO ai_chat_messages(id,session_id,role,content,created_at) VALUES ('a','old','user','旧消息','2026')",
    )
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0040_scheduled_chats.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(await (await f.send("GET", path)).json(), {
    tasks: [],
    diary: { ...diary, date: "2026-10-13", state: "idle" },
  });
  assert.equal(
    await f.db.prepare("SELECT content FROM ai_chat_messages").first("content"),
    "旧消息",
  );
});

test("only authenticated users can manage tasks, with validated schedules, bindings and effort", async (t) => {
  const { setup, json, create, list, calls } = await scheduler(t);
  const url = path + "/" + "0".repeat(24);
  for (const [method, endpoint] of [
    ["GET", path],
    ["POST", path],
    ["PUT", url],
    ["PATCH", url],
    ["DELETE", url],
    ["GET", url + "/runs"],
    ["POST", url + "/run"],
    ["POST", path + "/notifications"],
  ])
    await json(method, endpoint, undefined, 401);
  await setup();
  await json("GET", url + "/runs", undefined, 404);
  for (const invalid of [
    { name: "a".repeat(81) },
    { prompt: "   " },
    { prompt: "好".repeat(4001) },
    { providerId: "missing" },
    { model: "chat-model" },
    { reasoningEffort: "max" },
    { notification: "test" },
    { notification: null },
    { newChat: 1 },
    { sessionId: "other" },
    ...[
      null,
      { repeat: "daily", time: "24:01" },
      { repeat: "rare" },
      { repeat: "weekly", weekdays: [] },
      { repeat: "weekly", weekdays: [1, "6"] },
      { repeat: "weekly", weekdays: [8] },
      { repeat: "monthly", day: 0 },
      { repeat: "once", date: "2026-02-30" },
      { repeat: "once", date: "2026-10-12" },
    ].map((s) => ({ schedule: s && { time: "10:00", ...s } })),
  ])
    await json("POST", path, { ...template, ...invalid }, 400);
  assert.deepEqual((await list()).tasks, []);
  const task = await create({
    name: "",
    newChat: undefined,
    notification: undefined,
  });
  assert.equal(task.name, template.prompt);
  assert.equal(task.newChat, false);
  assert.equal(task.notification, "important");
  assert.equal(task.nextRunAt, "2026-10-13T01:15:00.000Z");
  await json("POST", `${path}/${task.id}/run`, { prompt: "替换指令" }, 400);
  assert.equal(calls.length, 0);
});

test("编辑已暂停的单次任务时也要校验未来的运行时间", async (t) => {
  const { setup, create, list, json } = await scheduler(t);
  await setup();
  const task = await create();
  const endpoint = path + "/" + task.id;
  await json("PATCH", endpoint, { enabled: false });
  const schedule = { repeat: "once", date: "2026-10-13", time: "08:59" };
  await json("PUT", endpoint, { ...template, schedule }, 400);
  assert.deepEqual((await list()).tasks[0].schedule, task.schedule);
  schedule.time = "09:01";
  const edited = await json("PUT", endpoint, { ...template, schedule });
  assert.equal(edited.state, "paused");
  assert.equal(edited.nextRunAt, null);
  const resumed = await json("PATCH", endpoint, { enabled: true });
  assert.equal(resumed.nextRunAt, "2026-10-13T01:01:00.000Z");
});

test("定时聊天跟随当前默认模型，固定选择、已执行的模型和缺失配置各自独立", async (t) => {
  const { f, setup, json, create, list, tick, calls, history, run } =
    await scheduler(t);
  await setup();
  const settings = "/api/assistant/settings";
  const follow = {
    ...template,
    providerId: "",
    model: "",
    reasoningEffort: undefined,
  };
  const missing = await json("POST", path, follow, 400);
  assert.match(missing.error, /模型供应商 → 模型分配/);
  const scheduled = { providerId: template.providerId, model: template.model };
  await json("PUT", settings, {
    providerId: template.providerId,
    model: "chat-model",
    featureModels: { scheduled },
  });
  for (const invalid of [
    { providerId: template.providerId },
    { model: template.model },
    { reasoningEffort: "high" },
  ])
    await json("POST", path, { ...follow, ...invalid }, 400);

  const task = await create(follow);
  assert.equal(task.providerId, "");
  assert.equal(task.model, "");
  assert.deepEqual((await list()).tasks, [task]);
  await run(task.id);
  await json("PUT", settings, { featureModels: {} });
  await f.now("2026-10-13T01:15:00Z");
  await tick();
  const [second, first] = (await history(task.id)).runs;
  assert.equal(first.model, scheduled.model);
  assert.equal(second.model, "chat-model");
  assert.equal(second.sessionId, first.sessionId);
  assert.ok(second.sessionId);
  assert.deepEqual(
    calls.map((body) => body.model),
    [scheduled.model, "chat-model"],
  );

  const url = path + "/" + task.id;
  const fixed = await json("PUT", url, template);
  assert.equal(fixed.model, template.model);
  await run(task.id);
  assert.equal(calls.at(-1).model, template.model);
  assert.equal(calls.at(-1).reasoning_effort, "xhigh");
  const updated = await json("PUT", url, follow);
  assert.equal(updated.model, "");
  assert.equal(updated.reasoningEffort, undefined);
  await json("PUT", settings, { providerId: "", model: "" });
  await run(task.id);
  const [failed] = (await history(task.id)).runs;
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /模型供应商 → 模型分配/);
  assert.equal(calls.length, 3, "默认模型清空后不沿用原会话模型");
});

test("scheduled runs use the real chat agent, save model effort and history, and include manual follow-ups", async (t) => {
  const { f, setup, json, create, tick, calls, history, list, notices, run } =
    await scheduler(t, (body) => {
      if (
        body.messages.at(-1).content === "整理今天的计划" &&
        !body.messages.some((m) => m.role === "tool")
      )
        return completion("", body, ["read_plans"]);
      return body.messages.at(-1).content === "继续"
        ? "再整理细节。"
        : "今天先写周报。";
    });
  await setup();
  await json("PATCH", "/api/chat/tools", {
    name: "create_plan",
    mode: "on_demand",
  });
  await f.create("today", "2026-10-13", "撰写周报");
  const task = await create();
  assert.equal(task.name, "早间计划");
  await f.now("2026-10-13T01:14:59Z");
  await tick();
  assert.equal(calls.length, 0);
  await f.now("2026-10-13T01:15:00Z");
  await tick();
  await tick();
  assert.equal(calls.length, 2);
  assert.ok(!calls[0].tools.some((t) => t.function.name === "create_plan"));
  assert.equal(calls[0].model, template.model);
  assert.equal(calls[0].reasoning_effort, "xhigh");
  assert.match(calls[0].messages[0].content, /2026-10-13 09:15/);
  assert.equal(calls[0].messages.at(-1).content, template.prompt);
  assert.match(calls[1].messages.at(-1).content, /撰写周报/);
  const [first] = (await history(task.id)).runs;
  assert.equal(first.status, "succeeded");
  assert.equal(first.result, "今天先写周报。");
  assert.equal(first.reasoningEffort, "xhigh");
  assert.equal(first.scheduledAt, task.nextRunAt);
  assert.equal((await list()).tasks[0].nextRunAt, "2026-10-14T01:15:00.000Z");
  assert.deepEqual(await notices(), [
    {
      taskId: task.id,
      name: task.name,
      status: "succeeded",
      preview: first.result,
    },
  ]);
  assert.deepEqual(await notices(), []);
  const sessionPath = "/api/chat/sessions/" + first.sessionId;
  const chat = await json("GET", sessionPath);
  const trace = await json("GET", sessionPath + "/trajectory");
  assert.equal(trace.runs[0].id, chat.messages.at(-1).id);
  assert.equal(
    trace.runs[0].records.find((record) => record.kind === "user").source,
    "定时任务",
  );
  assert.equal(chat.session.space, "chat");
  assert.equal(chat.session.title, task.name);
  assert.deepEqual(
    chat.messages.map((m) => m.content),
    [template.prompt, first.result],
  );
  await json("POST", "/api/chat/send", {
    sessionId: first.sessionId,
    content: "继续",
  });
  await f.now("2026-10-14T01:17:00Z");
  await tick();
  assert.ok(calls.at(-1).messages.some((m) => m.content === "再整理细节。"));
  const { runs } = await history(task.id);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].sessionId, first.sessionId);
  assert.equal((await json("GET", sessionPath)).messages.length, 6);
  assert.deepEqual(await notices(), [], "unchanged output is quiet");
  await json("DELETE", sessionPath, undefined, 204);
  assert.ok(
    (await history(task.id)).runs.every((r) => !r.result && !r.sessionId),
  );
  await run(task.id);
  assert.notEqual((await history(task.id)).runs[0].sessionId, first.sessionId);
});

test("manual runs keep the schedule, new-chat mode isolates each run, and deleting the task keeps chats", async (t) => {
  const { f, setup, json, create, run, history, list, calls, tick, notices } =
    await scheduler(t);
  await setup();
  const task = await create({ newChat: true, notification: "off" });
  const endpoint = path + "/" + task.id;
  assert.equal((await run(task.id)).nextRunAt, task.nextRunAt);
  assert.equal(
    (await json("PATCH", endpoint, { enabled: false })).nextRunAt,
    null,
  );
  await f.now("2026-10-13T01:17:00Z");
  await tick();
  assert.equal(calls.length, 1);
  const edited = await json("PUT", endpoint, {
    ...template,
    prompt: "换一句话",
    newChat: true,
    notification: "off",
  });
  assert.equal(edited.state, "paused");
  assert.equal((await run(task.id)).state, "paused");
  assert.equal(
    (await json("PATCH", endpoint, { enabled: true })).nextRunAt,
    "2026-10-14T01:15:00.000Z",
  );
  await f.now("2026-10-14T01:15:00Z");
  await tick();
  const { runs } = await history(task.id);
  assert.equal(new Set(runs.map((r) => r.sessionId)).size, 3);
  assert.equal(calls.at(-1).messages.at(-1).content, "换一句话");
  assert.ok(
    calls.every(
      (b) => b.messages.filter((m) => m.role === "user").length === 1,
    ),
  );
  assert.deepEqual(await notices(), []);
  await json("DELETE", endpoint, undefined, 204);
  assert.deepEqual((await list()).tasks, []);
  assert.equal(
    (await json("GET", "/api/chat/sessions/" + runs[0].sessionId)).messages
      .length,
    2,
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS count FROM scheduled_chat_runs")
      .first("count"),
    0,
  );
});

test("one-time jobs run once, simultaneous triggers share one claim and unfinished runs are visible", async (t) => {
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const { f, json, setup, create, tick, calls, list, history } =
    await scheduler(t, async () => {
      started.resolve();
      await finish.promise;
      return "已完成";
    });
  await setup();
  const task = await create({
    schedule: { repeat: "once", date: "2026-10-13", time: "09:01" },
  });
  await f.now("2026-10-13T01:01:00Z");
  const first = tick();
  try {
    await started.promise;
    const url = path + "/" + task.id;
    await tick();
    await json("POST", url + "/run", {}, 409);
    await json("DELETE", url, undefined, 409);
    assert.equal((await history(task.id)).runs[0].status, "running");
    assert.equal((await list()).tasks[0].lastStatus, "running");
  } finally {
    finish.resolve();
    await first;
  }
  await f.now("2026-10-14T01:01:00Z");
  await tick();
  assert.equal(calls.length, 1);
  const [saved] = (await list()).tasks;
  assert.equal(saved.state, "completed");
  assert.equal(saved.lastStatus, "succeeded");
  assert.equal(saved.nextRunAt, null);
  assert.equal(
    (await json("PUT", path + "/" + task.id, template)).state,
    "active",
  );
});

test("failed runs do not create chat messages, block other schedules, or retry each minute", async (t) => {
  const { f, setup, create, tick, calls, history, notices, json } =
    await scheduler(t, (body) =>
      body.messages.at(-1).content === "失败的任务"
        ? new Response("provider-secret", { status: 503 })
        : "成功",
    );
  await setup();
  const failed = await create({ prompt: "失败的任务" });
  const another = await create({ notification: "always" });
  await f.now("2026-10-13T01:17:00Z");
  await tick();
  await tick();
  assert.equal(calls.length, 2);
  const [failure] = (await history(failed.id)).runs;
  assert.equal(failure.status, "failed");
  assert.ok(failure.error);
  assert.doesNotMatch(failure.error, /provider-secret/);
  assert.equal(failure.sessionId, null);
  assert.equal((await history(another.id)).runs[0].result, "成功");
  assert.equal(
    (await json("GET", "/api/chat/sessions?space=chat")).sessions.length,
    1,
  );
  assert.deepEqual((await notices()).map((n) => n.status).sort(), [
    "failed",
    "succeeded",
  ]);
  await f.now("2026-10-14T01:17:00Z");
  await tick();
  assert.equal((await notices()).length, 2);
});

test("history has stable newest-first pages even for runs within the same second", async (t) => {
  const { setup, create, json, run, history } = await scheduler(t);
  await setup();
  const task = await create();
  const ids = [];
  for (let i = 0; i < 11; i++) ids.unshift((await run(task.id)).lastRunId);
  const { runs, nextBefore } = await history(task.id);
  assert.equal(runs.length, 10);
  const endpoint = path + "/" + task.id + "/runs?before=";
  const second = await json("GET", endpoint + nextBefore);
  assert.equal(second.nextBefore, null);
  assert.deepEqual(
    [...runs, ...second.runs].map((r) => r.id),
    ids,
  );
  await json("GET", endpoint + "abc", undefined, 400);
});

test("a busy minute leaves later tasks due and skips missed occurrences without replaying them", async (t) => {
  const { f, setup, create, tick, list, history, notices, calls } =
    await scheduler(t);
  await setup();
  const later = await create({ schedule: { repeat: "daily", time: "09:30" } });
  const first = await create({
    schedule: { repeat: "weekly", weekdays: [2, 5], time: "09:10" },
  });
  const second = await create({
    schedule: { repeat: "once", date: "2026-10-13", time: "09:25" },
  });
  await f.now("2026-10-17T01:45:00Z");
  await tick();
  assert.equal(calls.length, 2);
  assert.equal((await history(later.id)).runs.length, 0);
  const tasks = (await list()).tasks;
  assert.equal(
    tasks.find((entry) => entry.id === first.id).nextRunAt,
    "2026-10-20T01:10:00.000Z",
  );
  assert.equal(
    tasks.find((entry) => entry.id === second.id).state,
    "completed",
  );
  await f.now("2026-10-17T01:46:00Z");
  await tick();
  assert.equal(calls.length, 3);
  const [queued] = (await history(later.id)).runs;
  assert.equal(queued.scheduledAt, later.nextRunAt);
  assert.equal(queued.startedAt, "2026-10-17T01:46:00.000Z");
  assert.equal((await notices()).length, 3);
});

test("changing chat mode starts an independent conversation and then continues that conversation", async (t) => {
  const { setup, create, json, run, history, calls } = await scheduler(t);
  await setup();
  const task = await create();
  await run(task.id);
  await json("PUT", path + "/" + task.id, { ...template, newChat: true });
  await run(task.id);
  await json("PUT", path + "/" + task.id, {
    ...template,
    prompt: "接着上一轮",
  });
  await run(task.id);
  const [latest, independent, original] = (await history(task.id)).runs;
  assert.notEqual(original.sessionId, independent.sessionId);
  assert.equal(independent.sessionId, latest.sessionId);
  assert.equal(calls[1].messages.filter((m) => m.role === "user").length, 1);
  assert.deepEqual(
    calls[2].messages.filter((m) => m.role === "user").map((m) => m.content),
    [template.prompt, "接着上一轮"],
  );
});

test("interrupted scheduled chats notify once except for silent and manual runs", async (t) => {
  const { f, setup, create, tick, notices } = await scheduler(t);
  await setup();
  const expected = [];
  for (const [name, notification] of [
    ["变化", "important"],
    ["每次", "always"],
    ["关闭", "off"],
    ["手动", "always"],
  ]) {
    const task = await create({ name, notification });
    if (name === "变化" || name === "每次") expected.push(task.id);
    const start = "2026-10-12T00:00:00Z";
    await f.db
      .prepare(
        "INSERT INTO scheduled_chat_runs(id,task_id,started_at,scheduled_at,status,model) VALUES(?,?,?,?,'running','test')",
      )
      .bind(name, task.id, start, name === "手动" ? null : start)
      .run();
  }
  await tick();
  const items = await notices();
  assert.deepEqual(items.map((i) => i.taskId).sort(), expected.sort());
  assert.ok(items.every((i) => i.status === "failed"));
  await tick();
  assert.deepEqual(await notices(), []);
});
