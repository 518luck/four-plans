import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { fixture, applyMigration, origin } from "./fixture.mjs";
import { completion, disableChatTitles } from "./chat-fixture.mjs";

const binding = { providerId: "fixture", model: "fixture-model" };
const settings = "/api/assistant/settings";
async function setup(t) {
  const calls = [];
  const requests = [];
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      if (request.url === "https://webhook.test/reminder")
        return Response.json({ code: 0 });
      const next = calls.shift();
      await next?.beforeReply?.();
      return completion("今天好。", body, next ? [next] : []);
    },
  });
  await f.setup();
  async function json(method, path, data, status = 200) {
    const res = await f.send(method, path, data);
    assert.equal(res.status, status, await res.clone().text());
    return res.json();
  }
  await disableChatTitles(f);
  await json("PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试",
    protocol: "openai",
    baseUrl: "https://chat.test/v1",
    defaultModel: binding.model,
    apiKey: "fixture",
  });
  await json("PUT", settings, binding);
  return {
    f,
    json,
    requests,
    calls,
    send: async (content, extra = {}) =>
      (
        await json("POST", "/api/chat/send", {
          ...binding,
          space: "mascot",
          content,
          ...extra,
        })
      ).assistantMessage,
    talk: (scene = "welcome") =>
      json("POST", "/api/assistant/small-talk", { scene }),
    decide: (message, decision, status) =>
      json(
        "POST",
        "/api/assistant/proposals/" + message.id,
        { decision },
        status,
      ),
  };
}

test("升级保留既有聊天消息", async (t) => {
  const f = await fixture(t, {}, 57);
  await f.setup();
  await f.db
    .prepare(
      "INSERT INTO ai_chat_sessions(id,title,provider_id,model,created_at,updated_at) VALUES('s','记录','p','m','a','a')",
    )
    .run();
  await f.db
    .prepare(
      "INSERT INTO ai_chat_messages(id,session_id,role,content,model,created_at) VALUES('m','s','assistant','原文','m','a')",
    )
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0058_chat_proposals.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(
    await f.db
      .prepare("SELECT content,proposal_json FROM ai_chat_messages")
      .first(),
    { content: "原文", proposal_json: null },
  );
});

test("主动关心按不同日期计数，个人日记需授权且不向模型发送原文", async (t) => {
  const { f, talk, json, requests } = await setup(t);
  const note = (day) =>
    f.db
      .prepare("INSERT INTO personal_diary_entries(date,content) VALUES(?,?)")
      .bind(day, "私密原文，昨晚睡不着")
      .run();
  for (const day of ["10", "10", "11", "12"]) await note("2026-10-" + day);
  assert.equal((await talk()).text, "今天好。");
  await json("PUT", settings, { personalDiaryAccess: "true" }, 400);
  await json("PUT", settings, { personalDiaryAccess: true });
  await f.db
    .prepare("DELETE FROM personal_diary_entries WHERE date='2026-10-12'")
    .run();
  assert.equal((await talk()).text, "今天好。");
  await note("2026-10-12");
  const care = await talk();
  assert.match(care.text, /休息/);
  assert.equal(requests.length, 2);
  assert.equal((await talk("timed")).text, "今天好。");
  await f.now("2026-10-14T01:00:00Z");
  assert.equal((await talk()).text, "今天好。");
  assert.doesNotMatch(JSON.stringify(requests), /私密原文/);
});

test("按实际期限关心过期计划，排除已删除、已完成、未过期和持久计划", async (t) => {
  const { f, talk, json, send, calls, requests } = await setup(t);
  for (const [title, patch] of [
    ["完成", "done=1"],
    ["删除", "deleted_at='a'"],
    ["持久", "recurring_id='r'"],
    ["延期", "deadline='2026-10-16'"],
  ]) {
    const task = await f.create("three", "2026-10-01", title, 5);
    await f.db
      .prepare("UPDATE tasks SET " + patch + " WHERE id=?")
      .bind(task.id)
      .run();
  }
  await f.create("today", "2026-10-11", "只过期两天", 5);
  const plan = await f.create("week", "2026-10-04", "整理资料");
  await json("PATCH", "/api/chat/tools", { name: "read_plans", mode: "off" });
  assert.equal((await talk()).text, "今天好。");
  await json("PATCH", "/api/chat/tools", {
    name: "read_plans",
    mode: "on_demand",
  });
  const opening = await talk();
  assert.match(opening.text, /整理资料/);
  calls.push(
    { name: "read_history", args: { source: "plans", keyword: "整理资料" } },
    {
      name: "propose_reschedule",
      args: { moves: [{ id: plan.id, date: "2026-10-14" }] },
    },
  );
  const draft = await send("改到明天吧", {
    opening,
    requestId: "d".repeat(32),
  });
  assert.ok(
    requests.at(-1).tools.some((t) => t.function.name === "propose_reschedule"),
  );
  assert.equal(draft.proposal.moves[0].title, "整理资料");
  await f.now("2026-10-14T01:00:00Z");
  await json(
    "POST",
    "/api/assistant/proposals/" + draft.id,
    { decision: "apply" },
    409,
  );
});

test("历史检索区分多云记忆、个人日记与计划，限长且可续读，撤权后不再提供来源", async (t) => {
  const { f, json, send, calls, requests } = await setup(t);
  const old = "2025-01-01";
  const secret = "隐私标记";
  await f.db
    .prepare("INSERT INTO personal_diary_entries(date,content) VALUES(?,?)")
    .bind(old, "甲".repeat(800) + secret + "乙".repeat(500) + "末段")
    .run();
  await f.db
    .prepare("INSERT INTO mascot_notes(note_key,content) VALUES(?,?)")
    .bind(old, "记忆标记")
    .run();
  await f.db
    .prepare("INSERT INTO mascot_notes(note_key,content) VALUES(?,?)")
    .bind("2026-01-01", "近".repeat(4000))
    .run();
  await f.create("today", old, "历史计划");
  const sources = () =>
    requests.at(-1).tools?.find((t) => t.function.name === "read_history")
      ?.function.parameters.properties.source.enum;
  const lookup = async (args) => {
    calls.push({ name: "read_history", args });
    await send("查历史");
    return JSON.parse(requests.at(-1).messages.at(-1).content);
  };
  assert.match(
    JSON.stringify(await lookup({ source: "memory", keyword: "标记" })),
    /记忆标记/,
  );
  assert.deepEqual(sources(), ["memory", "plans"]);
  assert.doesNotMatch(JSON.stringify(requests[0]), /记忆标记|隐私标记/);
  assert.equal(
    (await lookup({ source: "plans", end: old })).records[0].title,
    "历史计划",
  );
  await json("PUT", settings, { personalDiaryAccess: true });
  const {
    records: [first],
  } = await lookup({ source: "diary", keyword: "标记" });
  assert.match(first.excerpt, /隐私标记/);
  assert.equal(first.excerpt.length, 360);
  assert.match(
    (await lookup({ source: "diary", offset: first.nextOffset })).records[0]
      .excerpt,
    /末段/,
  );
  await send("普通聊天", { space: "chat" });
  assert.equal(sources(), undefined);
  await send("不查资料", { includeContext: false });
  assert.equal(sources(), undefined);
  await json("PUT", settings, { personalDiaryAccess: false });
  await send("撤权");
  assert.deepEqual(sources(), ["memory", "plans"]);
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /隐私标记/);
});

test("模型返回工具请求前撤销日记授权，本轮也不再读取个人日记", async (t) => {
  const { f, json, send, calls, requests } = await setup(t);
  await json("PUT", settings, { personalDiaryAccess: true });
  await f.db
    .prepare(
      "INSERT INTO personal_diary_entries(date,content) VALUES('2026-10-12','撤权后不可见')",
    )
    .run();
  const started = Promise.withResolvers();
  const reply = Promise.withResolvers();
  calls.push({
    name: "read_history",
    args: { source: "diary" },
    beforeReply() {
      started.resolve();
      return reply.promise;
    },
  });
  const pending = send("查昨天的个人日记");
  try {
    await started.promise;
    await json("PUT", settings, { personalDiaryAccess: false });
  } finally {
    reply.resolve();
  }
  await pending;
  assert.equal(requests.length, 2);
  assert.doesNotMatch(JSON.stringify(requests[1]), /撤权后不可见/);
});

test("已清空的个人日记和多云记忆不占历史检索页", async (t) => {
  const { f, json, send, calls, requests } = await setup(t);
  await json("PUT", settings, { personalDiaryAccess: true });
  for (const [source, table, day] of [
    ["diary", "personal_diary_entries", "date"],
    ["memory", "mascot_notes", "note_key"],
  ]) {
    await f.db
      .prepare(
        `INSERT INTO ${table}(${day},content) VALUES('2026-10-12',?),('2026-10-11','仍可阅读')`,
      )
      .bind("\n\t　")
      .run();
    calls.push({ name: "read_history", args: { source } });
    await send("查询日记");
    const result = JSON.parse(requests.at(-1).messages.at(-1).content);
    assert.deepEqual(
      result.records.map((r) => r.excerpt),
      ["仍可阅读"],
    );
  }
});

test("主动关心从最近 60 篇非空日记中统计不同日期", async (t) => {
  const { f, json, talk } = await setup(t);
  await json("PUT", settings, { personalDiaryAccess: true });
  await f.db
    .prepare(
      "INSERT INTO mascot_notes(note_key,content) VALUES('2026-10-10','失眠'),('2026-10-11','失眠'),('2026-10-12','失眠')",
    )
    .run();
  await f.db
    .prepare(
      "INSERT INTO personal_diary_entries(date,content) SELECT '2026-10-13',value FROM json_each(?)",
    )
    .bind(JSON.stringify(Array(60).fill("\n　")))
    .run();
  assert.match((await talk()).text, /休息/);
});

test("改期必须确认，能补充、取消，版本冲突整批不动，确认只生效一次", async (t) => {
  const { f, json, calls, send, decide, requests } = await setup(t);
  const one = await f.create("today", "2026-10-03", "资料");
  const two = await f.create("week", "2026-10-12", "会议");
  await f.db
    .prepare(
      "UPDATE tasks SET reminder_time='10:00', reminder_date=scheduled_date,reminded_at='old' WHERE id=?",
    )
    .bind(two.id)
    .run();
  const tasks = async () =>
    (
      await f.db
        .prepare(
          "SELECT title,version,scheduled_date,reminder_date,reminded_at FROM tasks ORDER BY created_at,id",
        )
        .all()
    ).results;
  const original = await tasks();
  const propose = async (date) => {
    calls.push({
      name: "propose_reschedule",
      args: { moves: [one, two].map(({ id }) => ({ id, date })) },
    });
    const reply = await send("改到" + date);
    assert.equal(
      reply.proposal?.state,
      "pending",
      JSON.stringify(requests.at(-1).messages.at(-1)),
    );
    return reply;
  };
  const a = await propose("2026-10-14");
  assert.deepEqual(await tasks(), original);
  const b = await propose("2026-10-15");
  assert.match(JSON.stringify(requests.at(-1)), /计划改期记录.*2026-10-14/);
  await decide(a, "apply", 409);
  assert.equal((await decide(b, "cancel")).state, "cancelled");
  await decide(b, "apply", 409);
  assert.deepEqual(await tasks(), original);
  const c = await propose("2026-10-16");
  await f.db
    .prepare("UPDATE tasks SET version=version+1 WHERE id=?")
    .bind(one.id)
    .run();
  const changed = await tasks();
  await decide(c, "apply", 409);
  assert.deepEqual(await tasks(), changed);
  const d = await propose("2026-10-17");
  await json(
    "POST",
    "/api/assistant/proposals/" + d.id,
    { decision: "apply", moves: [] },
    400,
  );
  assert.equal((await decide(d, "apply")).state, "applied");
  const saved = await tasks();
  assert.deepEqual(
    saved.map((t) => t.scheduled_date),
    ["2026-10-17", "2026-10-17"],
  );
  const meeting = saved.find((t) => t.title === "会议");
  assert.equal(meeting.reminder_date, "2026-10-17");
  assert.equal(meeting.reminded_at, "");
  await decide(d, "apply", 409);
  assert.deepEqual(await tasks(), saved);
  const history = await json("GET", "/api/assistant/conversation");
  assert.deepEqual(
    history.messages.filter((m) => m.proposal).map((m) => m.proposal.state),
    ["superseded", "cancelled", "superseded", "applied"],
  );
});

test("确认改期只释放已变更的提醒领取，最后一分钟可发送一次", async (t) => {
  const { f, json, send, calls, requests, decide } = await setup(t);
  await json("PUT", "/api/settings/reminder", {
    enabled: true,
    webhookUrl: "https://webhook.test/reminder",
    defaultAdvance: 0,
  });
  await f.now("2026-10-13T15:59:00Z");
  const moved = await f.create("today", "2026-10-14", "改期提醒");
  const same = await f.create("week", "2026-10-12", "提醒日期不变");
  await f.db
    .prepare(
      "UPDATE tasks SET reminder_date=CASE WHEN id=? THEN '2026-10-14' ELSE '2026-10-13' END, reminder_time='00:10', reminder_advance=30, reminder_claimed_at='2026-10-13T15:58:00.000Z'",
    )
    .bind(moved.id)
    .run();
  calls.push({
    name: "propose_reschedule",
    args: {
      moves: [moved, same].map(({ id }) => ({ id, date: "2026-10-13" })),
    },
  });
  const draft = await send("两项都改到今天");
  await decide(draft, "apply");
  for (let i = 0; i < 2; i++) {
    const response = await f.mf.dispatchFetch(
      origin + "/cdn-cgi/local/scheduled",
    );
    assert.equal(response.status, 200, await response.text());
  }
  const notifications = requests.filter((body) => body.msg_type === "post");
  assert.equal(notifications.length, 1);
  assert.match(JSON.stringify(notifications[0]), /改期提醒/);
});

test("工具开关控制实际声明，关闭历史检索会暂停改期，系统保护固定开启", async (t) => {
  const { json, send, requests } = await setup(t);
  const set = (name, mode, status) =>
    json("PATCH", "/api/chat/tools", { name, mode }, status);
  const names = async () => {
    await send("下一条");
    return requests.at(-1).tools.map((t) => t.function.name);
  };
  await set("watchdog", "off", 400);
  await set("care_sleep", "on_demand", 400);
  await set("care_other", "auto", 400);
  await set("propose_reschedule", "auto", 400);
  await set("propose_reschedule", "off");
  assert.deepEqual(await names(), [
    "read_plans",
    "read_quit_summary",
    "read_history",
  ]);
  await set("read_history", "off");
  await set("propose_reschedule", "on_demand");
  assert.deepEqual(await names(), ["read_plans", "read_quit_summary"]);
  await set("read_history", "on_demand");
  assert.deepEqual(await names(), [
    "read_plans",
    "read_quit_summary",
    "read_history",
    "propose_reschedule",
  ]);
});

test("感知按主题独立开关，关键词可一次命中多种说法并返回相关位置", async (t) => {
  const { f, json, talk, send, requests, calls } = await setup(t);
  for (const [day, word] of [
    ["10", "跳槽"],
    ["11", "离职"],
    ["12", "换工作"],
  ]) {
    await f.db
      .prepare("INSERT INTO mascot_notes(note_key,content) VALUES(?,?)")
      .bind("2026-10-" + day, "失眠" + "甲".repeat(420) + word)
      .run();
  }
  const tools = (
    await json("PATCH", "/api/chat/tools", { name: "care_sleep", mode: "off" })
  ).tools;
  const sleep = tools.find((t) => t.name === "care_sleep");
  assert.equal(sleep.mode, "off");
  assert.match(sleep.care.rule, /14 天/);
  assert.equal((await talk()).care, undefined);
  await json("PATCH", "/api/chat/tools", { name: "care_sleep", mode: "auto" });
  assert.equal((await talk()).text, sleep.care.example);
  calls.push({
    name: "read_history",
    args: {
      source: "memory",
      keyword: "换工作",
      alternatives: ["跳槽", "离职", "跳槽"],
    },
  });
  await send("找换工作的记录");
  const result = JSON.parse(requests.at(-1).messages.at(-1).content);
  assert.equal(result.records.length, 3);
  for (const record of result.records)
    assert.match(record.excerpt, /换工作|跳槽|离职/);
});

test("集中到期仅统计当天截止的未完成普通计划，需显式开启", async (t) => {
  const { f, json, talk } = await setup(t);
  for (let i = 0; i < 4; i++) await f.create("today", "2026-10-13", "任务" + i);
  await f.create("three", "2026-10-12", "明天到期");
  const fifth = await f.create("month", "2026-10-01", "自定义截止日");
  await json("PATCH", "/api/chat/tools", { name: "care_busy", mode: "auto" });
  assert.equal((await talk()).care, undefined);
  await f.db
    .prepare("UPDATE tasks SET deadline='2026-10-13' WHERE id=?")
    .bind(fifth.id)
    .run();
  await json("PATCH", "/api/chat/tools", { name: "read_plans", mode: "off" });
  assert.equal((await talk()).care, undefined);
  await json("PATCH", "/api/chat/tools", {
    name: "read_plans",
    mode: "on_demand",
  });
  assert.match((await talk()).text, /好几件事到期/);
});

test("漏打感知按打卡换日时间计算，今天恢复打卡则跳过", async (t) => {
  const { f, json, talk } = await setup(t);
  const plan = await json(
    "POST",
    "/api/recurring",
    { title: "阅读", start: "2026-10-13", end: "2026-10-22" },
    201,
  );
  await json("PATCH", "/api/chat/tools", { name: "care_streak", mode: "auto" });
  await f.now("2026-10-15T23:59:59Z");
  await f.board("2026-10-16");
  assert.equal((await talk()).care, undefined);
  await f.now("2026-10-16T00:00:00Z");
  const update = (done) =>
    f.db
      .prepare(
        "UPDATE tasks SET done=? WHERE recurring_id=? AND scheduled_date='2026-10-16'",
      )
      .bind(done, plan.id)
      .run();
  await update(1);
  assert.equal((await talk()).care, undefined);
  await update(0);
  assert.match((await talk()).text, /阅读.*没打卡/);
});
