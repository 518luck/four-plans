import assert from "node:assert/strict";
import { test } from "vitest";
import { personalityTuning } from "../../shared/mascotPersonalities.mts";
import { readFile } from "node:fs/promises";
import { fixture, applyMigration } from "./fixture.mjs";
import { completion, disableChatTitles } from "./chat-fixture.mjs";

const binding = { providerId: "fixture", model: "fixture-model" };
const settings = "/api/assistant/settings";
async function setup(t, handleStructuredLogs) {
  const calls = [];
  const responses = [];
  const requests = [];
  const f = await fixture(t, {
    handleStructuredLogs,
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      const next = calls.shift();
      return completion(
        responses.shift() ?? "今天好。",
        body,
        next ? [next] : [],
      );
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
    respond: (result) => responses.push(JSON.stringify(result)),
    context: () => JSON.parse(requests.at(-1).messages.at(-1).content),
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

test("长期记忆只提供给多云，修改和清空后按最新内容读取", async (t) => {
  const { json, send, requests, talk } = await setup(t);
  for (const patch of [
    { mascotMemory: "云".repeat(1001) },
    { careDiary: 1 },
    { careEnabled: "true" },
    { careIntervalDays: 2 },
    { careTopics: "运动" },
    { careTopics: [""] },
    { careTopics: ["云".repeat(25)] },
    { careTopics: Array(11).fill("阅读") },
  ])
    await json("PUT", settings, patch, 400);
  await json("PUT", settings, { mascotMemory: "  考后想去徒步  " });
  await json("PUT", settings, { careIntervalDays: 3 });
  assert.equal((await json("GET", settings)).mascotMemory, "考后想去徒步");
  await send("记得什么");
  assert.match(JSON.stringify(requests.at(-1)), /考后想去徒步/);
  await json("POST", "/api/chat/send", { ...binding, content: "普通聊天" });
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /考后想去徒步/);
  await talk();
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /考后想去徒步/);
  await json("PUT", settings, { mascotMemory: "想去看海" });
  await send("出门建议");
  assert.match(JSON.stringify(requests.at(-1)), /想去看海/);
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /考后想去徒步/);
  await json("PUT", settings, { mascotMemory: "" });
  await send("聊聊");
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /想去看海|考后想去徒步/);
});

test("主动关心的正常静默不记日志，格式错误保留原因并省略原文", async (t) => {
  const warnings = [];
  const { json, respond, talk } = await setup(t, ({ level, message }) => {
    if (level === "warn") warnings.push(message);
  });
  await json("PUT", settings, { careEnabled: true });
  respond({ kind: "silent" });
  assert.equal(await talk(), null);
  assert.equal(warnings.length, 0);
  // 未指定下一条回复时，测试模型返回纯文本。
  assert.equal(await talk(), null);
  respond({ kind: "care", text: "私密内容" });
  assert.equal(await talk(), null);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /reason\W+invalid_json/);
  assert.match(warnings[0], /errorType\W+SyntaxError/);
  assert.match(warnings[1], /reason\W+invalid_decision/);
  assert.doesNotMatch(warnings.join(" "), /今天好|私密内容|fixture/);
});

test("个人日记主动分享独立授权，限量、可撤销，不写入记忆或预览", async (t) => {
  const { f, talk, json, send, requests, respond, context } = await setup(t);
  for (const day of ["06", "10", "11", "12", "13"])
    await f.db
      .prepare("INSERT INTO personal_diary_entries(date,content) VALUES(?,?)")
      .bind("2026-10-" + day, "私密原文" + day + "甲".repeat(240) + "文末")
      .run();
  await json("PUT", settings, { personalDiaryAccess: "true" }, 400);
  await json("PUT", settings, { carePersonalDiary: true }, 400);
  await json("PUT", settings, { personalDiaryAccess: true, careEnabled: true });
  respond({ kind: "silent" });
  assert.equal(await talk(), null);
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /私密原文/);
  await json("PUT", settings, { carePersonalDiary: true });
  for (const scene of ["operation", "finished"]) await talk(scene);
  await json("POST", "/api/assistant/small-talk", {
    scene: "welcome",
    preview: { id: "gentle", tuning: personalityTuning("gentle") },
  });
  assert.doesNotMatch(JSON.stringify(requests), /私密原文/);
  respond({ kind: "chat", text: "早上好。" });
  assert.equal((await talk("timed")).text, "早上好。");
  assert.equal(context().近期记录.length, 3);
  assert.match(JSON.stringify(context()), /私密原文13/);
  assert.doesNotMatch(JSON.stringify(context()), /私密原文10|私密原文06|文末/);
  await send("聊聊天");
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /私密原文/);
  await json("PUT", settings, { personalDiaryAccess: false });
  assert.equal(
    (await json("PUT", settings, { personalDiaryAccess: true }))
      .carePersonalDiary,
    false,
  );
  respond({ kind: "silent" });
  assert.equal(await talk(), null);
  assert.doesNotMatch(JSON.stringify(context()), /私密原文/);
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM mascot_notes").first("n"),
    0,
  );
});

test("用户接续已签名的关心时可以按需查计划和改期", async (t) => {
  const { f, talk, json, send, calls, requests, respond, context } =
    await setup(t);
  const plan = await f.create("week", "2026-10-04", "整理资料");
  await json("PUT", settings, { careEnabled: true, mascotMemory: "准备考试" });
  respond({ kind: "care", topic: "考试", text: "复习还顺利吗？" });
  const opening = await talk();
  assert.equal(opening.care, true);
  assert.equal(opening.text, "复习还顺利吗？");
  assert.deepEqual(context().近期记录, [{ 长期记忆: "准备考试" }]);
  calls.push(
    { name: "read_history", args: { source: "plans", keyword: "整理资料" } },
    {
      name: "propose_reschedule",
      args: { moves: [{ id: plan.id, date: "2026-10-14" }] },
    },
  );
  const draft = await send("帮我把整理资料改到明天吧", {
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

test("清空的日记不占用多云记忆或历史检索的名额", async (t) => {
  const { json, calls, send, requests } = await setup(t);
  await json("PUT", settings, { personalDiaryAccess: true });
  const blank = "　\n\t";
  await json("PUT", "/api/assistant/diary", { version: 0, content: blank });
  for (const [i, content] of ["保留正文", "", blank].entries()) {
    const note = await json(
      "POST",
      "/api/diary",
      {
        date: "2026-10-13",
        content: "保留正文",
        requestId: String(i).repeat(32),
      },
      201,
    );
    if (!content.trim())
      await json("PUT", "/api/diary/" + note.id, {
        version: note.version,
        date: note.date,
        content,
      });
  }
  for (const source of ["diary", "memory"]) {
    calls.push({ name: "read_history", args: { source } });
    await send("查历史");
    const messages = requests.at(-1).messages;
    const result = JSON.parse(messages.at(-1).content);
    assert.deepEqual(
      result.records.map((r) => r.excerpt),
      source === "diary" ? ["保留正文"] : [],
    );
    assert.doesNotMatch(messages[0].content, /以下是用户保存的长期记忆和日记/);
  }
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

test("多云改期按提前量拒绝过时的提醒，原提醒日期不变时仍可改期", async (t) => {
  const { f, json, calls, send, decide, requests } = await setup(t);
  const task = await json(
    "POST",
    "/api/tasks",
    {
      bucket: "today",
      title: "取件",
      date: "2026-10-14",
      reminderTime: "09:05",
      reminderAdvance: 10,
    },
    201,
  );
  const date = "2026-10-13";
  const propose = () => {
    calls.push({
      name: "propose_reschedule",
      args: { moves: [{ id: task.id, date }] },
    });
    return send("帮我把取件改到今天");
  };
  assert.equal((await propose()).proposal, undefined);
  assert.match(requests.at(-1).messages.at(-1).content, /提醒时间已过/);
  assert.equal((await f.board()).buckets.three[0].date, task.date);

  await json("PATCH", "/api/tasks/" + task.id, {
    version: task.version,
    reminderDate: date,
  });
  assert.equal((await decide(await propose(), "apply")).state, "applied");
  const [moved] = (await f.board()).buckets.today;
  assert.equal(moved.date, date);
  assert.equal(moved.reminderDate, date);
});

test("多云改期确认时跨午夜的提前提醒刚好到点，整批保留原状并可取消", async (t) => {
  const { f, json, calls, send, decide } = await setup(t);
  await f.now("2026-10-13T23:49:59+08:00");
  const first = await f.create("week", "2026-10-13", "整理资料");
  const second = await json(
    "POST",
    "/api/tasks",
    {
      title: "接站",
      bucket: "today",
      date: "2026-10-15",
      reminderTime: "00:05",
      reminderAdvance: 15,
    },
    201,
  );
  const before = await f.board();
  calls.push({
    name: "propose_reschedule",
    args: {
      moves: [first, second].map(({ id }) => ({ id, date: "2026-10-14" })),
    },
  });
  const draft = await send("把整理资料和接站改到明天");
  assert.equal(draft.proposal.state, "pending");
  await f.now("2026-10-13T23:50:00+08:00");
  const failure = await decide(draft, "apply", 400);
  assert.match(failure.error, /提醒时间已过/);
  const after = await f.board();
  assert.deepEqual(after.buckets, before.buckets);
  assert.deepEqual(after.nextReminder, before.nextReminder);
  assert.equal((await decide(draft, "cancel")).state, "cancelled");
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
    "skill",
    "read_plans",
    "read_quit_summary",
    "read_history",
  ]);
  await set("read_history", "off");
  await set("propose_reschedule", "on_demand");
  assert.deepEqual(await names(), ["skill", "read_plans", "read_quit_summary"]);
  await set("read_history", "on_demand");
  assert.deepEqual(await names(), [
    "skill",
    "read_plans",
    "read_quit_summary",
    "read_history",
    "propose_reschedule",
  ]);
});

test("历史检索可一次命中多种说法并返回相关位置", async (t) => {
  const { f, send, requests, calls } = await setup(t);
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

test("模型按记忆和日记选择闲聊、静默或关心，话题和频率由服务端限制", async (t) => {
  const { f, json, talk, requests, respond, context } = await setup(t);
  for (const day of ["10", "11", "12"])
    await json("PUT", "/api/assistant/diary?date=2026-10-" + day, {
      version: 0,
      content: "朋友失眠，我睡得很好",
    });
  await json(
    "PATCH",
    "/api/chat/tools",
    { name: "care_sleep", mode: "auto" },
    400,
  );
  assert.equal((await talk()).text, "今天好。");
  assert.equal(requests.length, 1);
  await json("PUT", settings, {
    careEnabled: true,
    mascotMemory: "考完想去看海",
    careTopics: ["旅行", " 阅读 "],
    careIntervalDays: 3,
  });
  const line = { kind: "care", topic: "旅行", text: "还想去海边走走吗？" };
  respond({ kind: "silent" });
  assert.equal(await talk("timed"), null);
  assert.equal(context().多云日记.length, 3);
  assert.deepEqual(context().近期记录, [{ 长期记忆: "考完想去看海" }]);
  assert.deepEqual(context().允许话题, ["旅行", "阅读"]);
  assert.equal(await talk(), null); // Free-form text is not a decision.
  respond({ kind: "chat", text: "早上好。" });
  const chat = await talk();
  assert.equal(chat.text, "早上好。");
  assert.equal(chat.care, undefined);
  respond({ ...line, topic: "睡眠" });
  assert.equal(await talk(), null);
  respond(line);
  await json(
    "POST",
    "/api/assistant/small-talk",
    { scene: "timed", recent: [line.text] },
    502,
  );
  respond(line);
  assert.equal((await talk()).care, true);
  assert.equal((await talk("timed")).text, "今天好。");
  assert.equal(context().近期记录, undefined);
  assert.doesNotMatch(
    await f.db
      .prepare("SELECT value FROM settings WHERE key='mascot_care'")
      .first("value"),
    /旅行|海边/,
  );
  await f.now("2026-10-15T01:00:00Z");
  assert.equal((await talk()).care, undefined);
  assert.equal(context().近期记录, undefined);
  await f.now("2026-10-16T01:00:00Z");
  respond(line);
  assert.equal(await talk(), null);
  respond({ ...line, topic: "阅读", text: "想一起挑本书吗？" });
  assert.equal((await talk()).care, true);
  await f.now("2026-10-20T01:00:00Z");
  respond(line);
  assert.equal((await talk()).care, true);
});

test("关闭多云日记后登录问候和定时搭话均不带日记，无依据时忽略关心", async (t) => {
  const { json, talk, respond, context } = await setup(t);
  await json("PUT", "/api/assistant/diary", {
    version: 0,
    content: "日记片段",
  });
  await json("PUT", settings, { careDiary: false });
  await talk();
  assert.deepEqual(context().多云日记, []);
  await json("PUT", settings, { careEnabled: true });
  respond({ kind: "care", topic: "兴趣", text: "想画画吗？" });
  assert.equal(await talk("timed"), null);
  assert.deepEqual(context().多云日记, []);
});

test("即使旧设置允许读取两类计划，登录问候和定时关心也不附带计划或打卡", async (t) => {
  const { f, json, talk, context, respond, requests } = await setup(t);
  await f.create("today", "2026-10-13", "提交预算表");
  await json(
    "POST",
    "/api/recurring",
    { title: "每日练琴", start: "2026-10-13", end: "2026-10-22" },
    201,
  );
  await json("PATCH", "/api/chat/tools", {
    name: "read_plans",
    mode: "on_demand",
  });
  const current = await json("PUT", settings, { careEnabled: true });
  const removed = { carePlans: true, careRecurring: true };
  await f.db
    .prepare("UPDATE settings SET value=? WHERE key='mascot_chat_settings'")
    .bind(JSON.stringify({ ...current, ...removed }))
    .run();

  for (const scene of ["welcome", "timed"]) {
    respond({ kind: "silent" });
    await talk(scene);
    assert.deepEqual(context().近期记录, []);
    assert.doesNotMatch(JSON.stringify(requests.at(-1)), /提交预算表|每日练琴/);
  }
  assert.deepEqual(await json("GET", settings), current);
  for (const key of Object.keys(removed))
    await json("PUT", settings, { [key]: true }, 400);
  const saved = await json("PUT", settings, { careDiary: false });
  assert.deepEqual(saved, { ...current, careDiary: false });
  const stored = await f.db
    .prepare("SELECT value FROM settings WHERE key='mascot_chat_settings'")
    .first("value");
  assert.deepEqual(JSON.parse(stored), saved);
});
