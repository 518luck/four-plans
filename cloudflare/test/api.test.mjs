import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, origin } from "./fixture.mjs";
test("private setup, secure sessions, CSRF and persistent login limits", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("GET", "/api/board")).status, 401);
  assert.equal((await f.send("GET", "/api/quote")).status, 401);
  assert.equal(
    (
      await f.send("POST", "/api/setup", {
        username: "x",
        password: "test-password-42",
        accessKey: "wrong",
      })
    ).status,
    403,
  );
  const session = await (await f.send("GET", "/api/session")).json();
  assert.deepEqual(session, { configured: false, user: null });
  await f.setup();
  assert.equal(
    (
      await f.send("POST", "/api/setup", {
        username: "x",
        password: "test-password-42",
        accessKey: "fixture-init-key",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await f.send(
        "POST",
        "/api/tasks",
        { title: "x", bucket: "today", date: "2026-10-13" },
        { Origin: "https://other.test" },
      )
    ).status,
    403,
  );
  const stored = await f.db.prepare("SELECT password_hash FROM users").first();
  assert.match(stored.password_hash, /^pbkdf2-sha256:100000:/);
  assert.ok(!stored.password_hash.includes("test-password"));
  assert.equal((await f.send("POST", "/api/logout")).status, 204);
  assert.equal((await f.send("GET", "/api/board")).status, 401);
  for (let i = 0; i < 10; i++)
    assert.equal(
      (
        await f.send("POST", "/api/login", {
          username: "测试空间",
          password: "incorrect",
        })
      ).status,
      401,
    );
  assert.equal(
    (
      await f.send("POST", "/api/login", {
        username: "测试空间",
        password: "test-password-42",
      })
    ).status,
    429,
  );
  await f.now("2026-10-13T01:16:00Z");
  assert.equal(
    (
      await f.send("POST", "/api/login", {
        username: "测试空间",
        password: "test-password-42",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await f.send("PUT", "/api/account/password", {
        currentPassword: "wrong",
        newPassword: "123",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await f.send("PUT", "/api/account/password", {
        currentPassword: "test-password-42",
        newPassword: "123",
      })
    ).status,
    200,
  );
  assert.equal((await f.send("POST", "/api/logout")).status, 204);
  assert.equal(
    (
      await f.send("POST", "/api/login", {
        username: "测试空间",
        password: "test-password-42",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await f.send("POST", "/api/login", {
        username: "测试空间",
        password: "123",
      })
    ).status,
    200,
  );
});
test("focus, task versions, actual completion time, moving and trash lifecycle", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const a = await f.create("today", "2026-10-13", "first", true),
    b = await f.create("today", "2026-10-13", "second", true);
  let board = await f.board();
  assert.equal(board.buckets.today.filter((v) => v.priority).length, 1);
  assert.equal(
    (
      await f.send("PATCH", "/api/tasks/" + a.id, {
        version: a.version,
        done: true,
      })
    ).status,
    409,
  );
  let r = await f.send("PATCH", "/api/tasks/" + b.id, {
    version: b.version,
    done: true,
  });
  assert.equal(r.status, 200);
  let task = await r.json();
  const completed = task.completedAt;
  await f.now("2026-10-14T01:00:00Z");
  r = await f.send("PATCH", "/api/tasks/" + b.id, {
    version: task.version,
    bucket: "week",
    date: "2026-10-14",
  });
  assert.equal(r.status, 200);
  task = await r.json();
  assert.equal(task.date, "2026-10-12");
  assert.equal(task.completedAt, completed);
  assert.equal(
    (await f.send("DELETE", "/api/tasks/" + b.id, { version: task.version }))
      .status,
    204,
  );
  board = await f.board("2026-10-14");
  assert.equal(board.statistics.completedPlans, 0);
  assert.equal(board.trash.length, 1);
  assert.equal(
    (
      await f.send("POST", "/api/trash/" + b.id + "/restore", {
        version: board.trash[0].version,
      })
    ).status,
    204,
  );
  board = await f.board("2026-10-14");
  task = board.buckets.week[0];
  assert.equal(task.completedAt, completed);
  assert.equal(board.statistics.completedPlans, 1);
  r = await f.send("PATCH", "/api/tasks/" + b.id, {
    version: task.version,
    done: false,
  });
  task = await r.json();
  assert.ok(!task.completedAt);
  assert.equal(
    (await f.send("DELETE", "/api/tasks/" + b.id, { version: task.version }))
      .status,
    204,
  );
  board = await f.board();
  assert.equal(
    (
      await f.send("DELETE", "/api/trash/" + b.id, {
        version: board.trash[0].version,
      })
    ).status,
    204,
  );
  assert.equal((await f.board()).statistics.totalPlans, 1);
});
test("daily goal catch-up, next-day revisions, pause/resume, tombstones and concurrency", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let r = await f.send("POST", "/api/recurring", {
    title: "每天读书",
    start: "2026-10-13",
    end: "2026-10-20",
  });
  assert.equal(r.status, 201, await r.clone().text());
  let goal = await r.json();
  let b = await f.board("2026-10-19");
  assert.equal(b.statistics.totalPlans, 1);
  assert.equal(b.buckets.today.length, 0);
  b = await f.board();
  const first = b.buckets.today[0];
  assert.equal(first.recurringId, goal.id);
  r = await f.send("PATCH", "/api/tasks/" + first.id, {
    version: first.version,
    done: true,
  });
  assert.equal(r.status, 200);
  r = await f.send("PATCH", "/api/recurring/" + goal.id, {
    version: goal.version,
    title: "每天写作",
  });
  assert.equal(r.status, 200);
  goal = await r.json();
  assert.equal((await f.board()).buckets.today[0].title, "每天读书");
  await f.now("2026-10-16T01:00:00Z");
  const boards = await Promise.all(
    Array.from({ length: 5 }, () => f.board("2026-10-16")),
  );
  for (const b of boards) {
    assert.equal(b.statistics.totalPlans, 4);
    assert.equal(b.carryovers.length, 0);
    assert.equal(b.statistics.completionRate, 25);
    assert.equal(b.buckets.today[0].title, "每天写作");
  }
  const task = boards[0].buckets.today[0];
  assert.equal(
    (await f.send("DELETE", "/api/tasks/" + task.id, { version: task.version }))
      .status,
    204,
  );
  b = await f.board("2026-10-16");
  assert.equal(
    (
      await f.send("DELETE", "/api/trash/" + task.id, {
        version: b.trash[0].version,
      })
    ).status,
    204,
  );
  await f.db.prepare("UPDATE recurring_plans SET generated_until=''").run();
  assert.equal((await f.board("2026-10-16")).buckets.today.length, 0);
  r = await f.send("PATCH", "/api/recurring/" + goal.id, {
    version: goal.version,
    status: "paused",
  });
  assert.equal(r.status, 200);
  goal = await r.json();
  await f.now("2026-10-19T01:00:00Z");
  assert.equal((await f.board("2026-10-19")).statistics.totalPlans, 3);
  r = await f.send("PATCH", "/api/recurring/" + goal.id, {
    version: goal.version,
    status: "active",
  });
  assert.equal(r.status, 200);
  goal = await r.json();
  assert.equal(goal.effectiveDate, "2026-10-19");
  assert.equal((await f.board("2026-10-19")).buckets.today.length, 1);
  await f.now("2026-10-20T01:00:00Z");
  assert.equal((await f.board("2026-10-20")).statistics.totalPlans, 5);
  await f.now("2026-10-22T01:00:00Z");
  assert.equal((await f.board("2026-10-22")).statistics.totalPlans, 5);
  assert.equal(
    (
      await f.send("PATCH", "/api/recurring/" + goal.id, {
        version: 1,
        status: "stopped",
      })
    ).status,
    409,
  );
});
test("resume materializes today once, keeps paused history and preserves tomorrow's edits", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let r = await f.send("POST", "/api/recurring", {
    title: "英语学习",
    start: "2026-10-13",
    end: "2026-10-30",
  });
  let plan = await r.json();
  const update = async (input) => {
    const response = await f.send("PATCH", `/api/recurring/${plan.id}`, {
      version: plan.version,
      ...input,
    });
    assert.equal(response.status, 200, await response.clone().text());
    plan = await response.json();
  };
  await update({ status: "paused" });
  await f.now("2026-10-15T16:00:00Z");
  assert.equal((await f.board("2026-10-16")).buckets.today.length, 0);
  await update({ title: "明天的新目标" });
  const responses = await Promise.all(
    Array.from({ length: 5 }, () =>
      f.send("PATCH", `/api/recurring/${plan.id}`, {
        version: plan.version,
        status: "active",
      }),
    ),
  );
  assert.deepEqual(
    responses.map((v) => v.status).sort(),
    [200, 409, 409, 409, 409],
  );
  plan = await responses.find((v) => v.status === 200).json();
  assert.equal(plan.effectiveDate, "2026-10-16");
  const count = await f.db
    .prepare(
      "SELECT COUNT(*) AS n FROM tasks WHERE recurring_id=? AND scheduled_date=?",
    )
    .bind(plan.id, "2026-10-16")
    .first();
  assert.equal(count.n, 1);
  let b = await f.board("2026-10-16");
  assert.equal(b.statistics.totalPlans, 2);
  const task = b.buckets.today[0];
  assert.equal(task.title, "英语学习");
  assert.equal(
    (
      await f.send("POST", `/api/recurring/${plan.id}/checkin`, {
        date: "2026-10-16",
        done: true,
      })
    ).status,
    200,
  );
  await update({ status: "paused" });
  await update({ status: "active" });
  b = await f.board("2026-10-16");
  assert.equal(b.buckets.today.length, 1);
  assert.equal(b.buckets.today[0].id, task.id);
  assert.equal(b.buckets.today[0].done, true);
  const history = await (
    await f.send("GET", `/api/recurring/${plan.id}/records`)
  ).json();
  assert.equal(
    history.records.find((v) => v.date === "2026-10-14").status,
    "paused",
  );
  assert.equal(
    history.records.find((v) => v.date === "2026-10-15").status,
    "paused",
  );
  assert.equal(
    history.records.find((v) => v.date === "2026-10-16").status,
    "completed",
  );
  await f.now("2026-10-17T01:00:00Z");
  b = await f.board("2026-10-17");
  assert.equal(b.buckets.today.length, 1);
  assert.equal(b.buckets.today[0].title, "明天的新目标");
  assert.equal(b.statistics.totalPlans, 3);
});

test("resume preserves deleted occurrences and respects a future start", async (t) => {
  const f = await fixture(t);
  await f.setup();
  for (const purge of [false, true]) {
    let response = await f.send("POST", "/api/recurring", {
      title: "已删除的每日任务",
      start: "2026-10-13",
      end: "2026-10-30",
    });
    let plan = await response.json();
    const task = (await f.board()).buckets.today.find(
      (v) => v.recurringId === plan.id,
    );
    assert.equal(
      (
        await f.send("DELETE", `/api/tasks/${task.id}`, {
          version: task.version,
        })
      ).status,
      204,
    );
    if (purge) {
      const trashed = (await f.board()).trash.find((v) => v.id === task.id);
      assert.equal(
        (
          await f.send("DELETE", `/api/trash/${task.id}`, {
            version: trashed.version,
          })
        ).status,
        204,
      );
    }
    for (const status of ["paused", "active"]) {
      response = await f.send("PATCH", `/api/recurring/${plan.id}`, {
        version: plan.version,
        status,
      });
      assert.equal(response.status, 200);
      plan = await response.json();
    }
    assert.equal(
      (await f.board()).buckets.today.some((v) => v.recurringId === plan.id),
      false,
    );
  }
  let response = await f.send("POST", "/api/recurring", {
    title: "未来开始",
    start: "2026-10-15",
    end: "2026-10-30",
  });
  let plan = await response.json();
  for (const status of ["paused", "active"]) {
    response = await f.send("PATCH", `/api/recurring/${plan.id}`, {
      version: plan.version,
      status,
    });
    assert.equal(response.status, 200);
    plan = await response.json();
  }
  assert.equal((await f.board()).statistics.totalPlans, 0);
  await f.now("2026-10-15T01:00:00Z");
  assert.equal((await f.board("2026-10-15")).buckets.today.length, 3);
});

test("legacy next-day resumes can activate today while combined content edits wait until tomorrow", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let r = await f.send("POST", "/api/recurring", {
    title: "英语学习",
    start: "2026-10-13",
    end: "2026-10-30",
  });
  let plan = await r.json();
  r = await f.send("PATCH", `/api/recurring/${plan.id}`, {
    version: plan.version,
    status: "paused",
  });
  assert.equal(r.status, 200);
  plan = await r.json();
  await f.now("2026-10-15T01:00:00Z");
  await f.db
    .prepare(
      "UPDATE recurring_plans SET status='active',effective_date='2026-10-16',version=version+1 WHERE id=?",
    )
    .bind(plan.id)
    .run();
  r = await f.send("PATCH", `/api/recurring/${plan.id}`, {
    version: plan.version + 1,
    status: "active",
    title: "恢复时修改的目标",
  });
  assert.equal(r.status, 200, await r.clone().text());
  plan = await r.json();
  assert.equal(plan.effectiveDate, "2026-10-15");
  assert.equal(
    (await f.board("2026-10-15")).buckets.today[0].title,
    "英语学习",
  );
  assert.equal((await f.board("2026-10-14")).buckets.today.length, 0);
  await f.now("2026-10-16T01:00:00Z");
  assert.equal(
    (await f.board("2026-10-16")).buckets.today[0].title,
    "恢复时修改的目标",
  );
});

test("historic leap-year statistics, resource truth and cached quote fallback", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const task = await f.create("today", "2024-02-29", "历史任务");
  await f.db
    .prepare("UPDATE tasks SET done=1,completed_at=? WHERE id=?")
    .bind("2024-02-28T16:30:00Z", task.id)
    .run();
  const now = await f.create("today", "2026-10-13", "今天");
  assert.equal(
    (
      await f.send("PATCH", "/api/tasks/" + now.id, {
        version: now.version,
        done: true,
      })
    ).status,
    200,
  );
  const stats = await (await f.send("GET", "/api/statistics?year=2024")).json();
  assert.equal(stats.days.length, 366);
  assert.equal(stats.days[59].count, 1);
  assert.equal(stats.completedPlans, 2);
  assert.equal(stats.currentStreak, 1);
  assert.equal(stats.years.length, 3);
  const resources = await (await f.send("GET", "/api/resources")).json();
  assert.equal(resources.cloudflareConnected, true);
  assert.equal(resources.memory.usedBytes, null);
  assert.ok(resources.storage.usedBytes > 0);
  const q = await (await f.send("GET", "/api/quote")).json();
  assert.equal(q.fallback, true);
  assert.ok(q.text);
  assert.deepEqual(await (await f.send("GET", "/api/quote")).json(), q);
  const exported = await (await f.send("GET", "/api/export")).json();
  assert.equal(exported.formatVersion, 2);
  assert.equal(exported.tasks.length, 2);
  assert.equal((await f.send("GET", "/api/statistics?year=2027")).status, 400);
  assert.equal(
    (
      await f.send("POST", "/api/tasks", {
        title: "bad",
        bucket: "today",
        date: "2026-02-30",
      })
    ).status,
    400,
  );
});

test("refreshing the daily quote updates the cache and skips identical quotes", async (t) => {
  const first = "认真做好今天的事。";
  const second = "慢慢走，也会到达。";
  const texts = [first, second, second];
  let fetches = 0;
  const f = await fixture(t, {
    bindings: {
      BOOTSTRAP_TOKEN: "fixture-init-key",
      TEST_NOW: "2026-10-13T01:00:00Z",
      QUOTE_URL: "https://quotes.test/encouragement",
    },
    outboundService: () => {
      const text = texts[fetches++];
      return text
        ? Response.json({ text: [text], author: ["语录作者"] })
        : new Response(null, { status: 503 });
    },
  });
  assert.equal(
    (await f.send("POST", "/api/quote", { text: first })).status,
    401,
  );
  await f.setup();
  const read = async () => (await f.send("GET", "/api/quote")).json();
  const refresh = async (text) => {
    const response = await f.send("POST", "/api/quote", { text });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await read()).text, first);
  const refreshed = await refresh(first);
  assert.equal(refreshed.text, second);
  assert.equal(refreshed.author, "语录作者");
  assert.deepEqual(await read(), refreshed);
  assert.equal(fetches, 2);
  const fallback = await refresh(second);
  assert.notEqual(fallback.text, second);
  assert.equal(fallback.fallback, true);
  assert.equal(fallback.author, "");
  const nextFallback = await refresh(fallback.text);
  assert.notEqual(nextFallback.text, fallback.text);
  assert.deepEqual(await read(), nextFallback);
});

test("reminder settings and task reminder flow", async (t) => {
  const f = await fixture(t);
  await f.setup();

  // Initial reminder settings
  const initRes = await f.send("GET", "/api/settings/reminder");
  assert.equal(initRes.status, 200);
  const initSettings = await initRes.json();
  assert.equal(initSettings.enabled, false);

  // Update reminder settings
  const updateRes = await f.send("PUT", "/api/settings/reminder", {
    enabled: true,
    webhookUrl: "https://open.feishu.cn/open-apis/bot/v2/hook/test-token",
    webhookSecret: "test-secret",
    defaultAdvance: 15,
  });
  assert.equal(updateRes.status, 200);

  // Verify updated settings
  const verifyRes = await f.send("GET", "/api/settings/reminder");
  assert.equal(verifyRes.status, 200);
  const settings = await verifyRes.json();
  assert.equal(settings.enabled, true);
  assert.equal(settings.defaultAdvance, 15);

  // Board contains reminderSettings
  const boardRes = await f.send("GET", "/api/board");
  assert.equal(boardRes.status, 200);
  const board = await boardRes.json();
  assert.equal(board.reminderSettings?.enabled, true);
  assert.equal(board.reminderSettings?.defaultAdvance, 15);

  // Create task with reminder
  const taskRes = await f.send("POST", "/api/tasks", {
    title: "飞书提醒计划",
    bucket: "today",
    date: "2026-10-13",
    priority: true,
    reminderTime: "14:30",
    reminderAdvance: 15,
  });
  assert.equal(taskRes.status, 201);
  const task = await taskRes.json();
  assert.equal(task.reminderTime, "14:30");
  assert.equal(task.reminderAdvance, 15);

  // Update task reminder
  const patchRes = await f.send("PATCH", "/api/tasks/" + task.id, {
    version: task.version,
    reminderTime: "15:00",
    reminderAdvance: 5,
  });
  assert.equal(patchRes.status, 200);
  const updated = await patchRes.json();
  assert.equal(updated.reminderTime, "15:00");
  assert.equal(updated.reminderAdvance, 5);
});

test("board returns the next pending reminder by trigger time across all plans", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const later = await f.send("POST", "/api/tasks", {
    title: "稍后提醒",
    bucket: "today",
    date: "2026-10-13",
    reminderTime: "10:15",
  });
  assert.equal(later.status, 201);

  const early = await f.send("POST", "/api/tasks", {
    title: "远期计划的提前提醒",
    bucket: "today",
    date: "2026-10-25",
    reminderDate: "2026-10-13",
    reminderTime: "10:30",
    reminderAdvance: 30,
  });
  assert.equal(early.status, 201);
  const task = await early.json();

  const board = await f.board();
  assert.ok(!Object.values(board.buckets).flat().some(({ id }) => id === task.id));
  assert.deepEqual(board.nextReminder, {
    title: "远期计划的提前提醒",
    at: "2026-10-13T02:00:00.000Z",
  });
  const completion = await f.send("PATCH", `/api/tasks/${task.id}`, {
    version: task.version,
    done: true,
  });
  assert.equal(completion.status, 200);
  assert.deepEqual((await f.board()).nextReminder, {
    title: "稍后提醒",
    at: "2026-10-13T02:15:00.000Z",
  });
  await f.now("2026-10-13T02:16:00Z");
  assert.equal((await f.board()).nextReminder, undefined);
});

test("day statistics detail endpoint", async (t) => {
  const f = await fixture(t);
  await f.setup();

  const taskRes = await f.send("POST", "/api/tasks", {
    title: "今日已完成任务",
    bucket: "today",
    date: "2026-10-13",
  });
  assert.equal(taskRes.status, 201);
  const task = await taskRes.json();

  await f.send("PATCH", "/api/tasks/" + task.id, {
    version: task.version,
    done: true,
  });

  await f.send("POST", "/api/tasks", {
    title: "今日未完成任务",
    bucket: "today",
    date: "2026-10-13",
  });

  // Create a 3-day task starting 2026-10-12 (cycle: 10-12, 10-13, 10-14)
  await f.send("POST", "/api/tasks", {
    title: "三天任务",
    bucket: "three",
    date: "2026-10-12",
  });

  // Query 2026-10-13 (Day 2 of three-day task): must NOT enter uncompleted yet
  const res = await f.send("GET", "/api/statistics/day?date=2026-10-13");
  assert.equal(res.status, 200);
  const detail = await res.json();
  assert.equal(detail.date, "2026-10-13");
  assert.equal(detail.completed.length, 1);
  assert.equal(detail.completed[0].id, task.id);
  assert.equal(detail.uncompleted.length, 1);
  assert.equal(detail.total, 2);
  assert.equal(detail.rate, 50);

  // Query 2026-10-14 (Day 3 of three-day task): enters 1天/today and uncompleted
  const res14 = await f.send("GET", "/api/statistics/day?date=2026-10-14");
  assert.equal(res14.status, 200);
  const detail14 = await res14.json();
  assert.equal(detail14.uncompleted.length, 1);
  assert.equal(detail14.uncompleted[0].bucket, "today");

  const badRes = await f.send("GET", "/api/statistics/day?date=bad-date");
  assert.equal(badRes.status, 400);
});

test("recurring records and checkin punch-in wall flow", async (t) => {
  const f = await fixture(t);
  await f.setup();

  const planRes = await f.send("POST", "/api/recurring", {
    title: "英语打卡计划",
    start: "2026-10-13",
    end: "2026-10-16",
  });
  assert.equal(planRes.status, 201);
  const plan = await planRes.json();

  // Move forward in time so 10-13, 10-14, 10-15 are past, 10-15 is today
  await f.now("2026-10-15T02:00:00Z");

  // Get initial records: 10-13 and 10-14 missed, 10-15 pending, 10-16 upcoming
  const recordsRes = await f.send("GET", `/api/recurring/${plan.id}/records`);
  assert.equal(recordsRes.status, 200);
  const history = await recordsRes.json();
  assert.equal(history.planId, plan.id);
  assert.equal(history.totalDays, 4);
  assert.equal(history.passedDays, 3);
  assert.equal(history.completedDays, 0);
  assert.equal(history.missedDays, 2);
  assert.equal(history.currentStreak, 0);

  // Retroactive checkin (补卡 2026-10-13)
  const checkinRes1 = await f.send(
    "POST",
    `/api/recurring/${plan.id}/checkin`,
    {
      date: "2026-10-13",
      done: true,
    },
  );
  assert.equal(checkinRes1.status, 200);
  const h1 = await checkinRes1.json();
  assert.equal(h1.completedDays, 1);
  assert.equal(h1.missedDays, 1);

  // Checkin today (2026-10-15)
  const checkinRes2 = await f.send(
    "POST",
    `/api/recurring/${plan.id}/checkin`,
    {
      date: "2026-10-15",
      done: true,
    },
  );
  assert.equal(checkinRes2.status, 200);
  const h2 = await checkinRes2.json();
  assert.equal(h2.completedDays, 2);
  assert.equal(h2.currentStreak, 1);

  // Board recurringPlans reflects missed and completed
  const b = await f.board("2026-10-15");
  const p = b.recurringPlans.find((item) => item.id === plan.id);
  assert.equal(p.completed, 2);
  assert.equal(p.missed, 1);
});

test("cancellation and continuing today accept the frontend payloads", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let task = await f.create("today", "2026-10-12", "重新安排的计划");
  let r = await f.send("PATCH", `/api/tasks/${task.id}`, {
    version: task.version,
    cancelledAt: "2026-10-13T01:00:00Z",
  });
  assert.equal(r.status, 200, await r.clone().text());
  task = await r.json();
  let b = await f.board();
  assert.equal(b.cancelled.length, 1);
  assert.equal(b.carryovers.length, 0);
  assert.equal(b.statistics.totalPlans, 0);

  r = await f.send("PATCH", `/api/tasks/${task.id}`, {
    version: task.version,
    bucket: "today",
    date: "2026-10-13",
    cancelledAt: "",
  });
  assert.equal(r.status, 200, await r.clone().text());
  task = await r.json();
  assert.ok(!task.cancelledAt);
  b = await f.board();
  assert.equal(b.cancelled.length, 0);
  assert.equal(b.buckets.today[0].id, task.id);
  assert.equal(b.statistics.totalPlans, 1);
});

test("promoted tasks can become today's priority through displayed bucket and date", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const original = await f.create("three", "2026-10-11", "第三天收尾");
  const displayed = (await f.board()).buckets.today.find(
    (v) => v.id === original.id,
  );
  assert.equal(displayed.bucket, "today");
  const r = await f.send("PATCH", `/api/tasks/${original.id}`, {
    version: displayed.version,
    bucket: displayed.bucket,
    date: displayed.date,
    priority: true,
  });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal((await r.json()).priority, true);
  const task = (await f.board()).buckets.today.find(
    (v) => v.id === original.id,
  );
  assert.equal(task.priority, true);
  assert.equal(task.date, "2026-10-13");
});

test("week tasks promote strictly to three bucket over the weekend without skipping to today", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const weekTask = await f.create("week", "2026-10-12", "周末收尾周目标");
  // 模拟时间推进到周日 10-18
  await f.now("2026-10-18T10:00:00Z");
  const b = await f.board("2026-10-18");
  const inThree = b.buckets.three.find((v) => v.id === weekTask.id);
  const inToday = b.buckets.today.find((v) => v.id === weekTask.id);
  assert.ok(inThree, "week task must promote to three bucket on Sunday");
  assert.equal(
    inToday,
    undefined,
    "week task must not skip level directly into today on Sunday",
  );
});

test("checkin uses the canonical occurrence through generation, moving, trash and purge", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let r = await f.send("POST", "/api/recurring", {
    title: "唯一打卡",
    start: "2026-10-14",
    end: "2026-10-16",
  });
  const plan = await r.json();
  await f.now("2026-10-14T01:00:00Z");
  const checkin = () =>
    f.send("POST", `/api/recurring/${plan.id}/checkin`, {
      date: "2026-10-14",
      done: true,
    });
  const responses = await Promise.all([checkin(), checkin(), checkin()]);
  for (const response of responses) {
    assert.equal(response.status, 200, await response.clone().text());
    const record = (await response.json()).records[0];
    assert.equal(record.status, "completed");
  }
  let rows = (
    await f.db
      .prepare("SELECT * FROM tasks WHERE recurring_id=?")
      .bind(plan.id)
      .all()
  ).results;
  assert.equal(rows.length, 1);
  const canonicalId = rows[0].id;
  const originalCompletedAt = rows[0].completed_at;
  r = await f.send("PATCH", `/api/tasks/${canonicalId}`, {
    version: rows[0].version,
    bucket: "week",
    date: "2026-10-14",
  });
  assert.equal(r.status, 200);
  let task = await r.json();
  r = await f.send("DELETE", `/api/tasks/${canonicalId}`, {
    version: task.version,
  });
  assert.equal(r.status, 204);
  const deleted = (await f.board("2026-10-14")).trash[0];
  await f.now("2026-10-15T01:00:00Z");
  r = await checkin();
  assert.equal(r.status, 200, await r.clone().text());
  const record = (await r.json()).records.find((v) => v.date === "2026-10-14");
  assert.equal(record.taskId, canonicalId);
  assert.equal(record.status, "completed");
  assert.equal(record.completedAt, originalCompletedAt);
  r = await f.send("POST", `/api/trash/${canonicalId}/restore`, {
    version: deleted.version,
  });
  assert.equal(r.status, 409);
  rows = (
    await f.db
      .prepare("SELECT * FROM tasks WHERE recurring_id=? AND id=?")
      .bind(plan.id, canonicalId)
      .all()
  ).results;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].deleted_at, null);
  assert.equal(rows[0].bucket, "week");
  assert.equal(rows[0].scheduled_date, "2026-10-12");

  assert.equal(
    (
      await f.send("DELETE", `/api/tasks/${canonicalId}`, {
        version: rows[0].version,
      })
    ).status,
    204,
  );
  task = (await f.board("2026-10-15")).trash.find((v) => v.id === canonicalId);
  assert.equal(
    (
      await f.send("DELETE", `/api/trash/${canonicalId}`, {
        version: task.version,
      })
    ).status,
    204,
  );
  r = await checkin();
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, "purged");
  assert.equal(
    await f.db
      .prepare("SELECT id FROM tasks WHERE id=?")
      .bind(canonicalId)
      .first(),
    null,
  );
});

test("inactive revisions reject checkins and history preserves the stopped final streak", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let r = await f.send("POST", "/api/recurring", {
    title: "暂停与停止",
    start: "2026-10-13",
    end: "2026-10-18",
  });
  let plan = await r.json();
  assert.equal(
    (
      await f.send("POST", `/api/recurring/${plan.id}/checkin`, {
        date: "2026-10-13",
        done: true,
      })
    ).status,
    200,
  );
  r = await f.send("PATCH", `/api/recurring/${plan.id}`, {
    version: plan.version,
    status: "paused",
  });
  plan = await r.json();
  await f.now("2026-10-14T01:00:00Z");
  r = await f.send("GET", `/api/recurring/${plan.id}/records`);
  let history = await r.json();
  assert.equal(
    history.records.find((v) => v.date === "2026-10-14").status,
    "paused",
  );
  assert.equal(
    history.records.find((v) => v.date === "2026-10-15").status,
    "paused",
  );
  assert.equal(
    (
      await f.send("POST", `/api/recurring/${plan.id}/checkin`, {
        date: "2026-10-14",
        done: true,
      })
    ).status,
    400,
  );
  r = await f.send("PATCH", `/api/recurring/${plan.id}`, {
    version: plan.version,
    status: "active",
  });
  plan = await r.json();
  assert.equal(
    (
      await f.send("POST", `/api/recurring/${plan.id}/checkin`, {
        date: "2026-10-14",
        done: true,
      })
    ).status,
    200,
  );
  await f.now("2026-10-15T01:00:00Z");
  assert.equal(
    (
      await f.send("POST", `/api/recurring/${plan.id}/checkin`, {
        date: "2026-10-15",
        done: true,
      })
    ).status,
    200,
  );
  r = await f.send("PATCH", `/api/recurring/${plan.id}`, {
    version: plan.version,
    status: "stopped",
  });
  assert.equal(r.status, 200);
  await f.now("2026-10-18T01:00:00Z");
  r = await f.send("GET", `/api/recurring/${plan.id}/records`);
  history = await r.json();
  assert.deepEqual(
    history.records.map((v) => v.date),
    ["2026-10-13", "2026-10-14", "2026-10-15"],
  );
  assert.equal(history.missedDays, 0);
  assert.equal(history.currentStreak, 3);
  assert.equal(history.longestStreak, 3);
  assert.equal(
    (
      await f.send("POST", `/api/recurring/${plan.id}/checkin`, {
        date: "2026-10-16",
        done: true,
      })
    ).status,
    400,
  );
  const counts = await f.db
    .prepare("SELECT COUNT(*) AS n FROM tasks WHERE recurring_id=?")
    .bind(plan.id)
    .first();
  assert.equal(counts.n, 3);
});

test("extending an expired goal leaves inactive dates outside its history", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let r = await f.send("POST", "/api/recurring", {
    title: "到期后续期",
    start: "2026-10-13",
    end: "2026-10-13",
  });
  const plan = await r.json();
  await f.now("2026-10-16T01:00:00Z");
  r = await f.send("PATCH", `/api/recurring/${plan.id}`, {
    version: plan.version,
    end: "2026-10-18",
  });
  assert.equal(r.status, 200);
  r = await f.send("GET", `/api/recurring/${plan.id}/records`);
  const history = await r.json();
  assert.deepEqual(
    history.records.map((v) => v.date),
    ["2026-10-13", "2026-10-17", "2026-10-18"],
  );
  assert.equal(
    (
      await f.send("POST", `/api/recurring/${plan.id}/checkin`, {
        date: "2026-10-15",
        done: true,
      })
    ).status,
    400,
  );
});

test("scheduled reminders skip cancelled tasks and re-arm after a date change", async (t) => {
  const notifications = [];
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    outboundService: async (request) => {
      notifications.push(await request.json());
      return Response.json({ code: 0 });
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
  const createReminder = async (title) => {
    const r = await f.send("POST", "/api/tasks", {
      title,
      bucket: "today",
      date: "2026-10-13",
      reminderTime: "09:00",
    });
    assert.equal(r.status, 201);
    return r.json();
  };
  let task = await createReminder("需要再次提醒");
  const cancelled = await createReminder("取消后不再提醒");
  assert.equal(
    (
      await f.send("PATCH", `/api/tasks/${cancelled.id}`, {
        version: cancelled.version,
        cancelledAt: "2026-10-13T01:00:00Z",
      })
    ).status,
    200,
  );
  const tick = async () => {
    const r = await f.mf.dispatchFetch(origin + "/cdn-cgi/local/scheduled");
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(await r.text(), "ok");
  };
  await tick();
  assert.equal(notifications.length, 1);
  assert.match(JSON.stringify(notifications[0]), /需要再次提醒/);
  task = (await f.board()).buckets.today.find((v) => v.id === task.id);
  assert.ok(task.remindedAt);
  let r = await f.send("PATCH", `/api/tasks/${task.id}`, {
    version: task.version,
    date: "2026-10-14",
  });
  assert.equal(r.status, 200);
  task = await r.json();
  assert.ok(!task.remindedAt);
  await f.now("2026-10-14T01:00:00Z");
  await tick();
  assert.equal(notifications.length, 2);
  await tick();
  assert.equal(notifications.length, 2);
});
