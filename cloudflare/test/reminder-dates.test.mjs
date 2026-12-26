import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { applyMigration, fixture, origin } from "./fixture.mjs";

async function reminders(t, outbound, handleStructuredLogs) {
  const notifications = [];
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    handleStructuredLogs,
    outboundService: async (request) => {
      notifications.push(await request.json());
      return (
        (await outbound?.(notifications.length)) ?? Response.json({ code: 0 })
      );
    },
  });
  await f.setup();
  assert.equal(
    (
      await f.send("PUT", "/api/settings/reminder", {
        enabled: true,
        webhookUrl: "https://webhook.test/reminder",
        defaultAdvance: 0,
      })
    ).status,
    200,
  );
  return {
    ...f,
    get db() {
      return f.db;
    },
    notifications,
    async trigger() {
      const r = await f.mf.dispatchFetch(origin + "/cdn-cgi/local/scheduled");
      assert.equal(r.status, 200, await r.text());
    },
    async create(input = {}) {
      const r = await f.send("POST", "/api/tasks", {
        title: "提醒日期",
        bucket: "today",
        date: "2026-10-13",
        reminderTime: "09:00",
        ...input,
      });
      assert.equal(r.status, 201, await r.clone().text());
      return r.json();
    },
    async patch(task, input) {
      const r = await f.send("PATCH", `/api/tasks/${task.id}`, {
        version: task.version,
        ...input,
      });
      assert.equal(r.status, 200, await r.clone().text());
      return r.json();
    },
  };
}

test("each reminder keeps its effective day and uses the board's exact bucket name", async (t) => {
  const f = await reminders(t);
  for (const bucket of ["today", "three", "week", "month"]) {
    const task = await f.create({ bucket });
    assert.equal(task.date, "2026-10-13");
    assert.equal(task.reminderDate, "2026-10-13");
  }
  await f.trigger();
  await f.trigger();
  assert.deepEqual(
    f.notifications
      .map(({ content }) =>
        content.post.zh_cn.content[0][0].text.split("\n").at(-1),
      )
      .sort(),
    [
      "📌 类别：今天计划",
      "📌 类别：三天计划",
      "📌 类别：周计划",
      "📌 类别：月计划",
    ].sort(),
  );
});

test("expired plans no longer appear in upcoming reminders or send notifications", async (t) => {
  const f = await reminders(t);
  const expired = await f.create({
    bucket: "week",
    date: "2026-10-06",
    reminderDate: "2026-10-13",
  });
  const board = await f.board();
  assert.equal(board.trash[0].id, expired.id);
  assert.equal(board.nextReminder, undefined);
  await f.trigger();
  assert.equal(f.notifications.length, 0);
  const restored = await f.send("POST", `/api/trash/${expired.id}/restore`, {
    version: expired.version,
    bucket: "today",
  });
  assert.equal(restored.status, 204);
  await f.trigger();
  assert.equal(f.notifications.length, 1);
});

test("reminder defaults reject the same invalid advances as individual tasks", async (t) => {
  const f = await reminders(t);
  for (const minutes of [-1, 0.5, 121, "无效"]) {
    const settings = await f.send("PUT", "/api/settings/reminder", {
      enabled: false,
      defaultAdvance: minutes,
    });
    assert.equal(settings.status, 400, String(minutes));
    const task = await f.send("POST", "/api/tasks", {
      title: "提前提醒",
      bucket: "today",
      date: "2026-10-13",
      reminderTime: "09:00",
      reminderAdvance: minutes,
    });
    assert.equal(task.status, 400, String(minutes));
  }
  const { reminderSettings } = await f.board();
  assert.equal(reminderSettings.enabled, true);
  assert.equal(reminderSettings.defaultAdvance, 0);
});

test("reminder date can change independently, survive edits and follow rescheduling", async (t) => {
  const f = await reminders(t);
  let task = await f.create({ bucket: "week", reminderDate: "2026-10-15" });
  task = await f.patch(task, { date: task.date, notes: "保留独立提醒日" });
  assert.equal(task.reminderDate, "2026-10-15");
  task = await f.patch(task, { reminderDate: "2026-10-13" });
  await f.trigger();
  assert.equal(f.notifications.length, 1);
  task = await f.patch(task, {
    bucket: "today",
    date: "2026-10-13",
    reminderDate: "2026-10-13",
    importance: 4,
  });
  assert.ok(
    task.remindedAt,
    "changing display placement must not re-arm an unchanged reminder",
  );
  await f.trigger();
  assert.equal(f.notifications.length, 1);
  task = await f.patch(task, {
    bucket: "week",
    date: "2026-10-12",
    reminderDate: "2026-10-13",
  });
  // Without an explicit reminder date, rescheduling moves the reminder too.
  task = await f.patch(task, { date: "2026-10-16" });
  assert.equal(task.date, "2026-10-16");
  assert.equal(task.reminderDate, "2026-10-16");
  assert.ok(!task.remindedAt);
  task = await f.patch(task, { reminderTime: "" });
  assert.ok(!task.reminderDate);
  const invalid = await f.send("POST", "/api/tasks", {
    title: "无效日期",
    bucket: "today",
    date: "2026-10-13",
    reminderTime: "09:00",
    reminderDate: "2026-02-30",
  });
  assert.equal(invalid.status, 400);
});

test("advance reminders cross midnight and do not fire again after midnight", async (t) => {
  const f = await reminders(t);
  await f.create({
    date: "2026-10-14",
    reminderTime: "00:10",
    reminderAdvance: 30,
  });
  await f.now("2026-10-13T15:39:00Z");
  await f.trigger();
  assert.equal(f.notifications.length, 0);
  await f.now("2026-10-13T15:40:00Z");
  await f.trigger();
  assert.equal(f.notifications.length, 1);
  await f.now("2026-10-13T16:00:00Z");
  await f.trigger();
  assert.equal(f.notifications.length, 1);
});

test("an old delivery cannot acknowledge a reminder rescheduled during its request", async (t) => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const f = await reminders(t, async (count) => {
    if (count === 1) {
      entered.resolve();
      await release.promise;
    }
  });
  let task = await f.create();
  const sending = f.trigger();
  try {
    await entered.promise;
    task = await f.patch(task, { date: "2026-10-14" });
  } finally {
    release.resolve();
    await sending;
  }
  const saved = await f.db
    .prepare("SELECT reminded_at FROM tasks WHERE id=?")
    .bind(task.id)
    .first();
  assert.equal(saved.reminded_at, "");
  await f.now("2026-10-14T01:00:00Z");
  await f.trigger();
  await f.trigger();
  assert.equal(f.notifications.length, 2);
});

test("reminder-date migration preserves existing dates and delivered state", async (t) => {
  const f = await reminders(t);
  const task = await f.create();
  await f.trigger();
  const before = await f.db
    .prepare("SELECT * FROM tasks WHERE id=?")
    .bind(task.id)
    .first();
  await f.db.prepare("DROP INDEX tasks_reminder_date").run();
  await f.db.prepare("ALTER TABLE tasks DROP COLUMN reminder_date").run();
  const migration = await readFile(
    new URL("../migrations/0004_add_reminder_date.sql", import.meta.url),
    "utf8",
  );
  await applyMigration(f.db, migration);
  const after = await f.db
    .prepare("SELECT * FROM tasks WHERE id=?")
    .bind(task.id)
    .first();
  assert.equal(after.reminder_date, before.scheduled_date);
  assert.equal(after.reminded_at, before.reminded_at);
  assert.equal(after.version, before.version);
});

test("overlapping ticks only deliver one copy of a plan reminder", async (t) => {
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers();
  const f = await reminders(t, async (count) => {
    if (count === 1) {
      entered.resolve();
      await release.promise;
    }
  });
  await f.create();
  const sending = f.trigger();
  try {
    await entered.promise;
    await f.trigger();
  } finally {
    release.resolve();
    await sending;
  }
  assert.equal(f.notifications.length, 1);
});

test("a failed delivery releases the reminder for the next tick", async (t) => {
  const f = await reminders(t, (count) => {
    if (count === 1) throw new Error("offline");
  });
  await f.create();
  await f.trigger();
  await f.trigger();
  await f.trigger();
  assert.equal(f.notifications.length, 2);
});

test("飞书提醒失败保留错误原文和请求编号，隐藏计划内容和地址", async (t) => {
  const errors = [];
  const f = await reminders(
    t,
    () =>
      new Response(
        "Gateway timeout at https://webhook.test/reminder (private-title private-notes)",
        { status: 502, headers: { "x-tt-logid": "gateway-trace" } },
      ),
    ({ level, message }) => {
      if (level === "error") errors.push(message);
    },
  );
  const task = await f.create({
    title: "private-title",
    notes: "private-notes",
  });
  await f.trigger();

  // Miniflare 将 Worker 输出的对象格式化成字符串。
  assert.equal(errors.length, 1);
  assert.match(errors[0], /event\W+reminder\.send_failed/);
  assert.match(errors[0], new RegExp(`taskId\\W+${task.id}`));
  assert.match(errors[0], /errorCode\W+webhook_failed/);
  assert.match(errors[0], /upstreamStatus\W+502/);
  assert.match(errors[0], /upstreamBody\W+Gateway timeout at/);
  assert.match(errors[0], /upstreamRequestId\W+gateway-trace/);
  assert.match(errors[0], /\[REDACTED\]/);
  assert.doesNotMatch(errors[0], /private-|webhook\.test/);
});

test("飞书返回 HTTP 200 时日志区分解析失败、缺少回执和明确拒绝", async (t) => {
  const replies = [
    new Response("<html>Gateway timeout</html>"),
    Response.json({ msg: "Missing authorization" }),
    Response.json(
      {
        code: 0,
        StatusCode: 1,
        msg: "sign match failed",
        sign: "private-sign",
      },
      { headers: { "X-Tt-Logid": "feishu-rejected" } },
    ),
    Response.json({ code: "bad_request" }),
  ];
  const errors = [];
  const f = await reminders(
    t,
    (count) => replies[count - 1],
    ({ level, message }) => {
      if (level === "error") errors.push(message);
    },
  );
  await f.create({ title: "private-title" });
  for (const i of replies.keys()) {
    await f.trigger();
    assert.equal(errors.length, i + 1);
    assert.match(errors[i], /event\W+reminder\.send_failed/);
    assert.match(errors[i], /upstreamStatus\W+200\b/);
    assert.doesNotMatch(errors[i], /private-|webhook\.test/);
  }
  assert.match(errors[0], /reason\W+invalid_json/);
  assert.match(errors[0], /causeType\W+SyntaxError/);
  assert.match(errors[1], /reason\W+missing_receipt/);
  assert.match(errors[2], /reason\W+rejected/);
  assert.match(errors[2], /upstreamCode\W+1\b/);
  assert.match(errors[3], /reason\W+invalid_receipt/);
  assert.match(errors[0], /<html>Gateway timeout<\/html>/);
  assert.match(errors[1], /Missing authorization/);
  assert.match(errors[2], /sign match failed/);
  assert.match(errors[2], /upstreamRequestId\W+feishu-rejected/);
  assert.match(errors[3], /bad_request/);
});

test("测试发送保留飞书的错误原话，客户端只显示可操作的提示", async (t) => {
  const errors = [];
  const f = await reminders(
    t,
    () =>
      Response.json({
        code: 19021,
        msg: "sign match failed",
        token: "private-token",
      }),
    ({ level, message }) => {
      if (level === "error") errors.push(message);
    },
  );
  const res = await f.send("POST", "/api/settings/reminder/test", {});
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), {
    code: "webhook_failed",
    error: "飞书推送失败 (19021)，请检查机器人设置",
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /sign match failed/);
  assert.doesNotMatch(errors[0], /private-token/);
});

test("飞书没有确认成功时，测试发送报错，定时提醒保留重试机会", async (t) => {
  const replies = [
    new Response("<html>请登录</html>"),
    Response.json({}),
    Response.json(null),
    Response.json({ code: 0, StatusCode: 1 }),
    new Response(null, { status: 204 }),
    Response.json({ StatusCode: 0 }),
  ];
  const f = await reminders(t, () => replies.shift());
  while (replies.length > 2) {
    const res = await f.send("POST", "/api/settings/reminder/test", {});
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, "webhook_failed");
  }
  await f.create();
  await f.trigger();
  assert.equal((await f.board()).buckets.today[0].remindedAt, undefined);
  await f.trigger();
  assert.ok((await f.board()).buckets.today[0].remindedAt);
  await f.trigger();
  assert.equal(f.notifications.length, 6);
});

test("claim migration preserves delivery history", async (t) => {
  const f = await fixture(t, {}, 49);
  await f.setup();
  const task = await f.create("today", "2026-10-13", "已发送");
  await f.db
    .prepare("UPDATE tasks SET reminded_at='2026-10-13T01:00:00Z' WHERE id=?")
    .bind(task.id)
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0050_reminder_claim.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(
    await f.db
      .prepare("SELECT reminded_at, reminder_claimed_at FROM tasks WHERE id=?")
      .bind(task.id)
      .first(),
    { reminded_at: "2026-10-13T01:00:00Z", reminder_claimed_at: null },
  );
});
test("interrupted reminder claims expire", async (t) => {
  const f = await reminders(t);
  const task = await f.create();
  await f.db
    .prepare("UPDATE tasks SET reminder_claimed_at=? WHERE id=?")
    .bind("2026-10-13T01:00:00.000Z", task.id)
    .run();
  await f.now("2026-10-13T01:01:00Z");
  await f.trigger();
  assert.equal(f.notifications.length, 0);
  await f.now("2026-10-13T01:06:00Z");
  await f.trigger();
  assert.equal(f.notifications.length, 1);
});

test("搁置暂停看板和飞书提醒，恢复当天计划后可正常发送", async (t) => {
  const f = await reminders(t);
  const task = await f.create();
  assert.ok((await f.board()).nextReminder);
  assert.equal(
    (await f.send("POST", `/api/tasks/${task.id}/shelve`, { version: 1 }))
      .status,
    204,
  );
  const board = await f.board();
  assert.equal(board.nextReminder, undefined);
  assert.deepEqual(board.buckets.today, []);
  await f.trigger();
  assert.equal(f.notifications.length, 0);
  assert.equal(
    (
      await f.send("POST", `/api/shelved/${task.id}/restore`, {
        version: 2,
        bucket: "today",
      })
    ).status,
    204,
  );
  await f.trigger();
  assert.equal(f.notifications.length, 1);
});
