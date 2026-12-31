import assert from "node:assert/strict";
import { test } from "vitest";
import { boardTools } from "../../shared/boardTools.ts";
import { completion, disableChatTitles } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

const date = "2026-10-13";
const binding = { providerId: "fixture", model: "fixture-model" };
const read = (args = {}) => ({ name: "read_plan_board", args });
const call = (name, args = {}) => ({ name, args });

async function setup(t) {
  let steps = [];
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (req) => {
      const body = await req.json();
      requests.push(body);
      const step = steps.shift();
      const batch =
        typeof step === "function" ? step(body.messages.at(-1).content) : step;
      return completion("请查看结果", body, batch ? [batch].flat() : []);
    },
  });
  const json = async (method, path, body, status = 200) => {
    const r = await f.send(method, path, body);
    assert.equal(r.status, status, await r.clone().text());
    return r.json();
  };
  await f.setup();
  await disableChatTitles(f);
  await json("PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试",
    protocol: "openai",
    apiKey: "fixture",
    baseUrl: "https://chat.local.test",
    defaultModel: binding.model,
  });
  const set = (name, mode = "on_demand") =>
    json("PATCH", "/api/chat/tools", { name, mode });
  for (const key of Object.keys(boardTools)) await set(key);
  const send = async (calls, extra = {}) => {
    steps = calls.slice();
    requests.length = 0;
    const result = await json("POST", "/api/chat/send", {
      ...binding,
      content: "按要求查看并调整计划总览",
      ...extra,
    });
    assert.equal(steps.length, 0);
    return result;
  };
  const decide = (response, decision = "apply", status = 200) =>
    json(
      "POST",
      "/api/assistant/proposals/" + response.assistantMessage.id,
      { decision },
      status,
    );
  const outputs = () =>
    requests
      .at(-1)
      .messages.filter((m) => m.role === "tool")
      .map((m) => m.content);
  const names = () => requests.at(-1).tools?.map((t) => t.function.name) ?? [];
  return { f, json, set, send, decide, outputs, names };
}

test("四格分页、进度和详情只返回看板记录，关闭读取授权后不能修改，定时任务不能操作总览", async (t) => {
  const { f, set, send, outputs, names, json } = await setup(t);
  await f.create("today", date, "重点", 5);
  await f.create("today", date, "普通", 1);
  for (let n = 0; n < 5; n++) await f.create("week", date, "周项目" + n);
  const task = await f.create("month", date, "读书");
  await json("PATCH", "/api/tasks/" + task.id, {
    version: 1,
    notes: "藏书清单",
  });
  await f.create("today", "2026-10-10", "不可见记录");
  await send([
    read(),
    read({ page: 2 }),
    read({ bucket: "month", keyword: "藏书" }),
    read({ id: task.id }),
  ]);
  const results = outputs();
  assert.doesNotMatch(results.join(""), /不可见记录|webhook|secret/i);
  const [page, more, filtered, details] = results.map((s) => JSON.parse(s));
  assert.equal(page.tasks.length, 6);
  assert.equal(page.today.focus, "重点");
  assert.equal(page.nextPage, 2);
  assert.deepEqual(page.counts, { today: 2, three: 0, week: 5, month: 1 });
  assert.equal(more.tasks.length, 2);
  assert.equal(filtered.tasks[0].id, task.id);
  assert.equal(filtered.tasks[0].notes, undefined);
  assert.equal(details.tasks[0].notes, "藏书清单");
  assert.ok(Object.keys(boardTools).every((name) => names().includes(name)));
  await send([], { includeContext: false });
  assert.ok(!names().some((n) => Object.hasOwn(boardTools, n)));
  await set("read_plans", "off");
  await send([]);
  assert.ok(!names().includes("read_plan_board"));
  assert.ok(!names().includes("set_plan_state"));
  await set("read_plans");
  await set("read_plan_board", "off");
  await send([]);
  assert.ok(!names().includes("update_plan"));
  await set("read_plan_board");
  const scheduled = await json(
    "POST",
    "/api/scheduled-tasks",
    {
      ...binding,
      prompt: "查看计划",
      schedule: { repeat: "daily", time: "11:00" },
    },
    201,
  );
  await json("POST", "/api/scheduled-tasks/" + scheduled.id + "/run", {});
  assert.ok(names().includes("read_plans"));
  assert.ok(!names().some((n) => Object.hasOwn(boardTools, n)));
  const history = await json(
    "GET",
    "/api/scheduled-tasks/" + scheduled.id + "/runs",
  );
  assert.equal(history.runs[0].status, "succeeded");
});

test("普通聊天在确认时原子保存内容、星级、提醒、移动、截止日和完成状态", async (t) => {
  const { f, send, decide, outputs, json } = await setup(t);
  const { id } = await f.create("today", date, "整理");
  const other = await f.create("today", date, "整理");
  const result = await send([
    read(),
    [
      call("update_plan", {
        id,
        title: "整理文档",
        notes: "周报",
        importance: 5,
        bucket: "month",
      }),
      call("update_plan", {
        id,
        remainingDays: 5,
        reminderTime: "19:00",
        reminderAdvance: 15,
      }),
      call("set_plan_completion", { id: other.id, done: true }),
    ],
  ]);
  const draft = result.assistantMessage.proposal;
  assert.equal(draft?.changes.length, 2, outputs().join("\n"));
  assert.notEqual(draft.changes[0].location, draft.changes[1].location);
  assert.equal(draft.changes[0].preview.length, 5, JSON.stringify(draft));
  assert.equal((await f.board()).buckets.week.length, 0);
  const saved = await decide(result);
  assert.equal(saved.state, "applied");
  const { buckets } = await f.board();
  const updated = buckets.week[0];
  assert.equal(updated.id, id);
  assert.equal(updated.title, "整理文档");
  assert.equal(updated.notes, "周报");
  assert.equal(updated.deadline, "2026-10-17");
  assert.equal(updated.reminderTime, "19:00");
  assert.equal(updated.reminderAdvance, 15);
  assert.equal(updated.importance, 5);
  assert.equal(updated.version, 2);
  assert.equal(buckets.today[0].done, true);
  assert.equal(
    (await json("GET", "/api/chat/sessions/" + result.session.id)).messages.at(
      -1,
    ).proposal.state,
    "applied",
  );
  await decide(result, "apply", 409);
  const undo = await send([
    read(),
    call("set_plan_completion", { id: other.id, done: false }),
    call("update_plan", { id, reminderTime: "" }),
  ]);
  await decide(undo);
  const after = await f.board();
  assert.equal(after.buckets.today[0].done, false);
  assert.equal(after.buckets.week[0].reminderTime, undefined);
});

test("当前轮未读、已过期草案、撤销和版本冲突均不能移出看板，确认搁置和回收不会永久删除", async (t) => {
  const { f, send, decide, outputs, json } = await setup(t);
  const one = await f.create("today", date, "搁置");
  const two = await f.create("week", date, "移出");
  const moves = [
    call("set_plan_state", { id: one.id, state: "shelved" }),
    call("set_plan_state", { id: two.id, state: "trashed" }),
  ];
  const unknown = await send([moves]);
  assert.equal(unknown.assistantMessage.proposal, undefined);
  assert.match(outputs().join(""), /先用 read_plan_board/);
  const previous = await send([read(), moves]);
  await send([], { sessionId: previous.session.id });
  await decide(previous, "apply", 409);
  const cancelled = await send([read(), moves]);
  assert.equal((await decide(cancelled, "cancel")).state, "cancelled");
  await decide(cancelled, "apply", 409);
  const changed = await send([read(), moves]);
  await json("PATCH", "/api/tasks/" + two.id, { version: 1, title: "已改名" });
  await decide(changed, "apply", 409);
  assert.equal((await f.board()).shelved.length, 0);
  const latest = await send([read(), moves], { space: "mascot" });
  assert.equal((await decide(latest)).state, "applied");
  const board = await f.board();
  assert.equal(board.shelved[0].id, one.id);
  assert.equal(board.trash[0].id, two.id);
});

test("标签随回复创建，可同时用于新旧计划，工具与编辑器共用标签分类校验", async (t) => {
  const { f, send, set, outputs, decide, json } = await setup(t);
  await set("create_plan");
  const { id } = await f.create("today", date, "原任务");
  const other = await json(
    "POST",
    "/api/tags",
    { scope: "blog", name: "非计划", color: "#995577" },
    201,
  );
  const tag = call("create_plan_tag", { name: "办公", color: "#22aa33" });
  const result = await send([
    read(),
    tag,
    (s) => {
      const tagIds = [JSON.parse(s).id];
      return [
        call("update_plan", { id, mode: "add", tagIds }),
        call("create_plan", { bucket: "week", title: "新任务", date, tagIds }),
      ];
    },
  ]);
  const overview = async (response) =>
    (
      await json(
        "GET",
        "/api/chat/sessions/" + response.session.id + "/overview",
      )
    ).runs.at(-1).created;
  assert.deepEqual(await overview(result), { tag: "办公", plan: "新任务" });
  const duplicate = await send([tag]);
  assert.equal(duplicate.createdPlanTagId, undefined);
  assert.equal(await overview(duplicate), undefined);
  const tagId = result.createdPlanTagId;
  assert.ok(tagId, outputs().join("\n"));
  assert.deepEqual((await f.board()).buckets.week[0].tagIds, [tagId]);
  await decide(result);
  assert.deepEqual((await f.board()).buckets.today[0].tagIds, [tagId]);
  const bad = await send([
    read({ tagsOnly: true }),
    read(),
    call("update_plan", { id, mode: "replace", tagIds: [other.id] }),
  ]);
  assert.doesNotMatch(outputs()[0], /非计划/);
  assert.equal(bad.assistantMessage.proposal, undefined);
  assert.match(outputs().at(-1), /标签不存在或分类不符/);
});

test("聊天与标签管理按同一套名称规则查找已有标签", async (t) => {
  const { json, send, outputs } = await setup(t);
  const create = (name) =>
    json("POST", "/api/tags", { scope: "plan", name, color: "#22aa33" }, 201);
  await create("École");
  const tag = await create("école");
  await send([call("create_plan_tag", { name: "éCOLE", color: tag.color })]);
  assert.equal(JSON.parse(outputs()[0]).id, tag.id);
});

test("提醒按提前量校验并跟随新日期，跨日后确认失效", async (t) => {
  const { f, send, outputs, decide } = await setup(t);
  const { id } = await f.create("today", date, "取件");
  const expired = await send([
    read(),
    call("update_plan", {
      id,
      reminderTime: "09:05",
      reminderAdvance: 10,
    }),
  ]);
  assert.equal(expired.assistantMessage.proposal, undefined);
  assert.match(outputs().at(-1), /提醒时间已过/);
  const combined = await send([
    read(),
    call("update_plan", {
      id,
      bucket: "today",
      date: "2026-10-15",
      reminderTime: "08:30",
    }),
  ]);
  assert.equal(
    combined.assistantMessage.proposal.changes[0].patch.reminderDate,
    "2026-10-15",
  );
  const scheduled = await send([
    read(),
    call("update_plan", { id, bucket: "today", date: "2026-10-14" }),
    call("update_plan", { id, reminderTime: "08:30" }),
  ]);
  assert.equal(
    scheduled.assistantMessage.proposal.changes[0].patch.reminderDate,
    "2026-10-14",
  );
  await f.now("2026-10-13T16:01:00Z");
  await decide(scheduled, "apply", 409);
});

test("同轮先设置提醒再改期，确认后提醒随新开始日移动，改期时指定的提醒日优先", async (t) => {
  const { f, send, decide } = await setup(t);
  const { id } = await f.create("today", date, "取件");
  const moved = await send([
    read(),
    call("update_plan", { id, reminderTime: "19:00" }),
    call("update_plan", { id, date: "2026-10-14" }),
  ]);
  assert.equal(
    moved.assistantMessage.proposal.changes[0].patch.reminderDate,
    "2026-10-14",
  );
  await decide(moved);
  const [task] = (await f.board()).buckets.three;
  assert.equal(task.date, "2026-10-14");
  assert.equal(task.reminderDate, task.date);
  assert.equal(task.reminderTime, "19:00");

  const explicit = await send([
    read(),
    call("update_plan", {
      id,
      date: "2026-10-15",
      reminderDate: "2026-10-14",
      reminderTime: "18:00",
    }),
  ]);
  await decide(explicit);
  const [updated] = (await f.board()).buckets.three;
  assert.equal(updated.date, "2026-10-15");
  assert.equal(updated.reminderDate, "2026-10-14");
  assert.equal(updated.reminderTime, "18:00");
});

test("今日语录只读真实缓存，换日时间确认后保存，过时的草案不能覆盖手动修改", async (t) => {
  const { f, send, decide, json, outputs } = await setup(t);
  await f.db
    .prepare(
      "INSERT INTO daily_quotes VALUES ('2026-10-13','旧内置语录','','内置文案',1)",
    )
    .run();
  await send([read({ quoteOnly: true })]);
  assert.equal(JSON.parse(outputs()[0]).quote, null);
  await f.db
    .prepare(
      "UPDATE daily_quotes SET text='真实语录',source='万象语录',fallback=0",
    )
    .run();
  const quote = await json("GET", "/api/quote");
  await send([read({ quoteOnly: true })]);
  assert.equal(JSON.parse(outputs()[0]).quote.text, quote.text);
  const result = await send([
    call("set_recurring_cutoff", { cutoffTime: "04:30" }),
  ]);
  assert.equal((await f.board()).recurringCutoffTime, "08:00");
  await decide(result);
  assert.equal((await f.board()).recurringCutoffTime, "04:30");
  const stale = await send([
    call("set_recurring_cutoff", { cutoffTime: "07:00" }),
  ]);
  await json("PUT", "/api/settings/recurring-cutoff", { cutoffTime: "06:00" });
  await decide(stale, "apply", 409);
  assert.equal((await f.board()).recurringCutoffTime, "06:00");
});

test("编辑计划一次提交多个字段，只改日期时保持原计划格，并拒绝不完整的组合", async (t) => {
  const { f, send, decide, outputs } = await setup(t);
  const { id } = await f.create("week", date, "周任务");
  for (const args of [
    { id, mode: "add" },
    { id, reminderDate: "2026-10-14" },
    { id, deadline: "2026-10-20", remainingDays: 3 },
    { id },
  ]) {
    const result = await send([read(), call("update_plan", args)]);
    assert.equal(
      result.assistantMessage.proposal,
      undefined,
      JSON.stringify(args),
    );
  }
  assert.match(outputs().join(""), /请提供要修改的计划内容/);
  const moved = await send([
    read(),
    call("update_plan", { id, date: "2026-10-14" }),
  ]);
  assert.equal(
    moved.assistantMessage.proposal.changes[0].patch.bucket,
    undefined,
  );
  await decide(moved);
  const updated = (await f.board("2026-10-14")).buckets.week.find(
    (task) => task.id === id,
  );
  assert.equal(updated.bucket, "week");
  assert.equal(updated.date, "2026-10-14");
  assert.equal(updated.deadline, undefined);
});
