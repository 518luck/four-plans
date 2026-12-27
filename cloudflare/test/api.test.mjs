import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { applyMigration, fixture, origin } from "./fixture.mjs";

async function seedInactiveRecurringPlan(db, id, status, effectiveDate) {
  await db
    .prepare(
      "UPDATE recurring_plans SET status=?,effective_date=?,version=version+1 WHERE id=?",
    )
    .bind(status, effectiveDate, id)
    .run();
}

test("deleting a stopped recurring plan removes its records and never regenerates its tasks", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const date = "2026-10-13";
  const kept = await f.create("today", date, "独立计划");
  const create = await f.send("POST", "/api/recurring", {
    title: "要删除的持久计划",
    start: date,
    end: "2026-10-19",
  });
  assert.equal(create.status, 201, await create.clone().text());
  const plan = await create.json();
  const route = `/api/recurring/${plan.id}`;
  const trashRoute = `/api/trash/recurring/${plan.id}`;
  const checked = await f.send("POST", `${route}/checkin`, {
    date,
    done: true,
  });
  assert.equal(checked.status, 200, await checked.clone().text());
  await seedInactiveRecurringPlan(f.db, plan.id, "stopped", "2026-10-14");
  const [current] = (await f.board()).endedRecurringPlans;
  assert.equal(current.status, "stopped");

  assert.equal(
    (await f.send("DELETE", trashRoute, { version: plan.version })).status,
    409,
  );
  const records = await (await f.send("GET", `${route}/records`)).json();
  assert.equal(records.completedDays, 1);
  assert.equal(
    (await f.send("DELETE", trashRoute, { version: current.version })).status,
    204,
  );
  assert.equal((await f.send("GET", `${route}/records`)).status, 404);
  assert.equal(
    (await f.send("POST", `${route}/checkin`, { date, done: true })).status,
    404,
  );
  await f.now("2026-10-14T01:00:00Z");
  const board = await f.board("2026-10-14");
  assert.deepEqual(board.recurringPlans, []);
  assert.deepEqual(board.endedRecurringPlans, []);
  assert.deepEqual(board.buckets.today, []);
  assert.deepEqual(
    board.trash.map(({ id }) => id),
    [kept.id],
  );
  assert.equal(board.statistics.completedPlans, 0);
  const counts = await f.db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM tasks WHERE recurring_id=?1) AS tasks,
            (SELECT COUNT(*) FROM recurring_occurrences WHERE plan_id=?1) AS occurrences,
            (SELECT COUNT(*) FROM recurring_revisions WHERE plan_id=?1) AS revisions`,
    )
    .bind(plan.id)
    .first();
  assert.deepEqual(counts, { tasks: 0, occurrences: 0, revisions: 0 });
});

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
test("the importance migration preserves existing focus and ordinary tasks", async (t) => {
  const f = await fixture(t, {}, 32);
  await f.setup();
  await f.db
    .prepare(
      `INSERT INTO tasks(id,user_id,title,bucket,scheduled_date,created_at,updated_at,priority)
     VALUES ('a',1,'普通计划','today','2026-10-13','2026-10-13','2026-10-13',0),
            ('b',1,'重点计划','today','2026-10-13','2026-10-13','2026-10-13',1)`,
    )
    .run();
  await f.migrateTo();
  assert.deepEqual(
    (await f.board()).buckets.today.map(({ title, importance }) => [
      title,
      importance,
    ]),
    [
      ["重点计划", 5],
      ["普通计划", 1],
    ],
  );
});

test("importance survives completion, moving and the trash lifecycle", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const a = await f.create("today", "2026-10-13", "first", 3),
    b = await f.create("today", "2026-10-13", "second", 5);
  let board = await f.board();
  assert.deepEqual(
    board.buckets.today.map((task) => task.importance),
    [5, 3],
  );
  assert.equal(board.buckets.today[1].version, a.version);
  assert.equal(
    (
      await f.send("PATCH", "/api/tasks/" + a.id, {
        version: a.version + 1,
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
  assert.equal(task.date, "2026-10-14");
  assert.equal(task.completedAt, completed);
  assert.equal(
    (await f.send("DELETE", "/api/tasks/" + b.id, { version: task.version }))
      .status,
    204,
  );
  board = await f.board("2026-10-14");
  assert.equal(board.statistics.completedPlans, 0);
  assert.deepEqual(board.trash.map(({ id }) => id).sort(), [a.id, b.id].sort());
  const trashedTask = board.trash.find(({ id }) => id === b.id);
  assert.equal(
    (
      await f.send("POST", "/api/trash/" + b.id + "/restore", {
        version: trashedTask.version,
        bucket: "week",
      })
    ).status,
    204,
  );
  board = await f.board("2026-10-14");
  task = board.buckets.week[0];
  assert.equal(task.completedAt, completed);
  assert.equal(task.importance, 5);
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

test("all four buckets default to one star and sort by editable importance", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const date = "2026-10-13";
  for (const bucket of ["today", "three", "week", "month"]) {
    const defaultTask = await f.create(bucket, date, "默认星级");
    assert.equal(defaultTask.importance, 1);
    const other = await f.create(bucket, date, "较高星级", 4);
    const response = await f.send("PATCH", `/api/tasks/${defaultTask.id}`, {
      version: defaultTask.version,
      importance: 5,
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).importance, 5);
    const bucketTasks = (await f.board()).buckets[bucket];
    assert.deepEqual(
      bucketTasks.map((task) => task.id),
      [defaultTask.id, other.id],
    );
  }
  for (const importance of [0, 6, 2.5, "4", true]) {
    assert.equal(
      (
        await f.send("POST", "/api/tasks", {
          title: "无效星级",
          bucket: "today",
          date,
          importance,
        })
      ).status,
      400,
    );
  }
});

test("deleted and overdue plans share the recycle bin and editing the date brings them back", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const overdue = await f.create("today", "2026-10-13", "逾期计划");
  const deleted = await f.create("today", "2026-10-13", "手动删除的计划");
  const toPurge = await f.create("today", "2026-10-13", "要永久删除的逾期计划");
  assert.equal(
    (
      await f.send("DELETE", `/api/tasks/${deleted.id}`, {
        version: deleted.version,
      })
    ).status,
    204,
  );
  await f.now("2026-10-14T01:00:00Z");
  const board = await f.board("2026-10-14");
  assert.deepEqual(board.buckets.today, []);
  assert.equal(board.trash.length, 3);

  for (const original of [overdue, deleted]) {
    const task = board.trash.find(({ id }) => id === original.id);
    const route = `/api/trash/${task.id}`;
    const updated = await f.send("PATCH", route, {
      version: task.version,
      notes: "编辑正文时保留在回收站",
      date: task.date,
    });
    assert.equal(updated.status, 200, await updated.clone().text());
    const edited = await updated.json();
    assert.equal(edited.deletedAt, task.deletedAt);
    assert.equal(edited.notes, "编辑正文时保留在回收站");
    assert.ok(
      (await f.board("2026-10-14")).trash.some(({ id }) => id === task.id),
    );

    assert.equal(
      (
        await f.send("PATCH", route, {
          version: edited.version,
          date: "2026-10-12",
        })
      ).status,
      400,
    );
    const moved = await f.send("PATCH", route, {
      version: edited.version,
      date: "2026-10-14",
    });
    assert.equal(moved.status, 200, await moved.clone().text());
    const active = await moved.json();
    assert.equal(active.deletedAt, undefined);
    assert.equal(active.version, edited.version + 1);
    assert.equal(
      (await f.send("DELETE", route, { version: active.version })).status,
      409,
    );
  }

  assert.equal(
    (
      await f.send("DELETE", `/api/trash/${toPurge.id}`, {
        version: toPurge.version,
      })
    ).status,
    204,
  );
  const finalBoard = await f.board("2026-10-14");
  assert.deepEqual(finalBoard.trash, []);
  assert.deepEqual(
    finalBoard.buckets.today.map(({ id }) => id).sort(),
    [overdue.id, deleted.id].sort(),
  );
});

test("daily goal catch-up, next-day revisions, tombstones and concurrency", async (t) => {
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
    assert.equal(b.trash.length, 0);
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
  await f.now("2026-10-20T01:00:00Z");
  assert.equal((await f.board("2026-10-20")).statistics.totalPlans, 7);
  await f.now("2026-10-22T01:00:00Z");
  assert.equal((await f.board("2026-10-22")).statistics.totalPlans, 7);
  assert.equal((await f.board("2026-10-22")).buckets.today.length, 0);
  assert.equal(
    (
      await f.send("PATCH", "/api/recurring/" + goal.id, {
        version: 1,
        title: "已过期的修改请求",
      })
    ).status,
    409,
  );
});
test("legacy paused and stopped recurring plans stay ended when edited", async (t) => {
  const f = await fixture(t);
  await f.setup();
  for (const status of ["paused", "stopped"]) {
    const created = await f.send("POST", "/api/recurring", {
      title: "每日学习",
      start: "2026-10-13",
      end: "2026-10-18",
    });
    assert.equal(created.status, 201);
    const plan = await created.json();
    const route = `/api/recurring/${plan.id}`;
    await seedInactiveRecurringPlan(f.db, plan.id, status, "2026-10-14");
    const current = (await f.board()).endedRecurringPlans.find(
      (item) => item.id === plan.id,
    );
    assert.equal(current.status, "stopped");

    const edited = await f.send("PATCH", route, {
      version: current.version,
      title: "已结束的每日学习",
      notes: "整理历史记录",
    });
    assert.equal(edited.status, 200, await edited.clone().text());
    const updated = await edited.json();
    assert.equal(updated.title, "已结束的每日学习");
    assert.equal(updated.notes, "整理历史记录");
    assert.equal(updated.status, "stopped");
    assert.equal(updated.end, plan.end);
    assert.equal(updated.effectiveDate, "2026-10-14");
    assert.equal(
      (
        await f.send("PATCH", route, {
          version: updated.version,
          end: "2026-10-20",
        })
      ).status,
      409,
    );
    for (const requestedStatus of ["active", "paused", "stopped"]) {
      assert.equal(
        (
          await f.send("PATCH", route, {
            version: updated.version,
            status: requestedStatus,
          })
        ).status,
        400,
      );
    }
  }

  await f.now("2026-10-15T01:00:00Z");
  const board = await f.board("2026-10-15");
  assert.equal(board.buckets.today.length, 0);
  assert.deepEqual(board.recurringPlans, []);
  assert.equal(board.endedRecurringPlans.length, 2);
  for (const plan of board.endedRecurringPlans) {
    const route = `/api/recurring/${plan.id}`;
    assert.equal(plan.status, "stopped");
    assert.equal(plan.generated, 1);
    const checked = await f.send("POST", `${route}/checkin`, {
      date: "2026-10-13",
      done: true,
    });
    assert.equal(checked.status, 200);
    const history = await checked.json();
    assert.deepEqual(
      history.records.map(({ date }) => date),
      ["2026-10-13"],
    );
    assert.equal(history.completedDays, 1);
    assert.equal(history.currentStreak, 1);
    assert.equal(history.missedDays, 0);
    assert.equal(
      (await f.send("POST", `${route}/checkin`, { date: "2026-10-14" })).status,
      400,
    );
  }
});

test("historic leap-year statistics, resource truth and no fabricated quote on upstream failure", async (t) => {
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
  assert.deepEqual(stats.days[59], { date: "2024-02-29", count: 1 });
  assert.equal(stats.completedPlans, 2);
  assert.equal(stats.currentStreak, 1);
  assert.equal(stats.years.length, 3);
  const resources = await (await f.send("GET", "/api/resources")).json();
  assert.equal(resources.cloudflareConnected, true);
  assert.equal(resources.memory.usedBytes, null);
  assert.ok(resources.storage.usedBytes > 0);
  assert.equal((await f.send("GET", "/api/quote")).status, 502);
  assert.equal(await f.db.prepare("SELECT 1 FROM daily_quotes").first(), null);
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
  const second = "慢慢走， 也会到达。";
  const spaced = "  慢慢走，\n  也会到达。";
  const texts = [first, second];
  const author = "名".repeat(59) + "🌱著";
  let fetches = 0;
  const f = await fixture(t, {
    bindings: {
      BOOTSTRAP_TOKEN: "fixture-init-key",
      TEST_NOW: "2026-10-13T01:00:00Z",
      QUOTE_URL: "https://quotes.test/encouragement",
    },
    outboundService: () => {
      fetches++;
      const text = texts.shift();
      return text
        ? Response.json({
            text: [text],
            author: [fetches === 2 ? author : "语录作者"],
          })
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
  await f.db
    .prepare(
      "INSERT INTO daily_quotes VALUES ('2026-10-13','旧内置语录','','内置文案',1)",
    )
    .run();
  assert.equal((await read()).text, first);
  const refreshed = await refresh(first);
  assert.equal(refreshed.text, second);
  assert.deepEqual(await read(), refreshed);
  assert.equal(fetches, 2);
  for (const [text, upstream, status] of [
    [second, second, 409],
    [second, spaced, 409],
    [spaced, second, 409],
    [second, null, 502],
  ]) {
    texts.push(upstream);
    const response = await f.send("POST", "/api/quote", { text });
    assert.equal(response.status, status);
    assert.equal(
      (await response.json()).code,
      status === 409 ? "quote_unchanged" : "quote_unavailable",
    );
    assert.deepEqual(await read(), refreshed);
  }
  assert.equal(refreshed.author, author);
  const beforeBlank = fetches;
  assert.equal(
    (await f.send("POST", "/api/quote", { text: " \t\n " })).status,
    400,
  );
  assert.equal(fetches, beforeBlank);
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
    importance: 4,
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
  const laterTask = await later.json();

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
  assert.ok(
    !Object.values(board.buckets)
      .flat()
      .some(({ id }) => id === task.id),
  );
  assert.deepEqual(board.nextReminder, {
    taskId: task.id,
    title: "远期计划的提前提醒",
    at: "2026-10-13T02:00:00.000Z",
  });
  const completion = await f.send("PATCH", `/api/tasks/${task.id}`, {
    version: task.version,
    done: true,
  });
  assert.equal(completion.status, 200);
  assert.deepEqual((await f.board()).nextReminder, {
    taskId: laterTask.id,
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

  // The three-day plan is due today.
  const res14 = await f.send("GET", "/api/statistics/day?date=2026-10-14");
  assert.equal(res14.status, 200);
  const detail14 = await res14.json();
  assert.deepEqual(
    detail14.uncompleted.map((task) => task.title),
    ["三天任务"],
  );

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

test("formerly cancelled plans move to trash and can be restored", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const task = await f.create("today", "2026-10-13", "原来取消的计划");
  const alreadyTrashed = await f.create(
    "today",
    "2026-10-13",
    "原来删除的计划",
  );
  const cancelledAt = "2026-10-13T00:10:00Z";
  const deletedAt = "2026-10-13T00:20:00Z";
  // Recreate the previous tasks schema to exercise the migration on existing data.
  await f.db.batch([
    f.db.prepare("ALTER TABLE tasks ADD COLUMN cancelled_at TEXT"),
    f.db.prepare(
      "ALTER TABLE tasks ADD COLUMN priority INTEGER NOT NULL DEFAULT 0",
    ),
  ]);
  await f.db.batch([
    f.db
      .prepare("UPDATE tasks SET cancelled_at=?,notes=? WHERE id=?")
      .bind(cancelledAt, "已有正文", task.id),
    f.db
      .prepare("UPDATE tasks SET cancelled_at=?,deleted_at=? WHERE id=?")
      .bind(cancelledAt, deletedAt, alreadyTrashed.id),
  ]);
  const migration = await readFile(
    new URL(
      "../migrations/0028_move_cancelled_tasks_to_trash.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await applyMigration(f.db, migration);
  await f.db.prepare("ALTER TABLE tasks DROP COLUMN priority").run();

  let board = await f.board();
  assert.equal(board.buckets.today.length, 0);
  assert.equal(board.statistics.totalPlans, 0);
  const migrated = board.trash.find((item) => item.id === task.id);
  assert.equal(migrated.deletedAt, cancelledAt);
  assert.equal(migrated.version, task.version + 1);
  assert.equal(
    board.trash.find((item) => item.id === alreadyTrashed.id).deletedAt,
    deletedAt,
  );
  const restored = await f.send("POST", `/api/trash/${task.id}/restore`, {
    version: migrated.version,
    bucket: "today",
  });
  assert.equal(restored.status, 204);
  board = await f.board();
  assert.deepEqual(
    board.trash.map((item) => item.id),
    [alreadyTrashed.id],
  );
  const active = board.buckets.today[0];
  assert.equal(active.id, task.id);
  assert.equal(active.date, task.date);
  assert.equal(active.notes, "已有正文");
  assert.equal(active.done, false);
});

test("ordinary trash entries can return to each of the four plan buckets", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const today = "2026-10-13";
  for (const bucket of ["today", "three", "week", "month"]) {
    const task = await f.create("today", "2026-10-12", `恢复到 ${bucket}`);
    const route = `/api/trash/${task.id}/restore`;
    const restore = (body) =>
      f.send("POST", route, { version: task.version, ...body });
    assert.equal((await restore({})).status, 400);
    assert.equal((await restore({ bucket: "recurring" })).status, 400);
    assert.equal((await restore({ bucket })).status, 204);
    assert.equal((await restore({ bucket })).status, 409);

    const board = await f.board();
    const restored = board.buckets[bucket].find((item) => item.id === task.id);
    assert.equal(restored?.date, today);
    assert.equal(restored?.title, task.title);
    assert.equal(restored?.recurringId, undefined);
    assert.equal(
      board.trash.some((item) => item.id === task.id),
      false,
    );
  }

  const task = await f.create("today", today, "当天删除的普通计划");
  assert.equal(
    (await f.send("DELETE", `/api/tasks/${task.id}`, { version: task.version }))
      .status,
    204,
  );
  const trashed = (await f.board()).trash.find((item) => item.id === task.id);
  assert.equal(
    (
      await f.send("POST", `/api/trash/${task.id}/restore`, {
        version: trashed.version,
        bucket: "today",
      })
    ).status,
    204,
  );
  assert.ok(
    (await f.board()).buckets.today.some((item) => item.id === task.id),
  );
});

test("restoring recurring plans starts a new period and retains past check-ins", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const originalDate = "2026-10-13";
  const restoredStart = "2026-10-17";
  const restoredEnd = "2026-10-18";
  const plans = [];
  for (const stopped of [false, true]) {
    const create = await f.send("POST", "/api/recurring", {
      title: stopped ? "已停止的计划" : "已到期的计划",
      start: originalDate,
      end: stopped ? "2026-10-20" : originalDate,
    });
    assert.equal(create.status, 201);
    const plan = await create.json();
    const route = `/api/recurring/${plan.id}`;
    const checked = await f.send("POST", `${route}/checkin`, {
      date: originalDate,
      done: true,
    });
    assert.equal(checked.status, 200);
    const { taskId } = (await checked.json()).records[0];
    assert.equal(
      (
        await f.send("POST", `${route}/restore`, {
          version: plan.version,
          start: restoredStart,
          end: restoredEnd,
        })
      ).status,
      409,
    );
    if (stopped) {
      await seedInactiveRecurringPlan(f.db, plan.id, "stopped", "2026-10-14");
    }
    plans.push({ plan, route, taskId });
  }

  await f.now("2026-10-16T01:00:00Z");
  const trash = (await f.board("2026-10-16")).endedRecurringPlans;
  for (const { plan, route } of plans) {
    const { version } = trash.find((entry) => entry.id === plan.id);
    const restore = (body) =>
      f.send("POST", `${route}/restore`, {
        version,
        start: restoredStart,
        end: restoredEnd,
        ...body,
      });
    assert.equal((await restore({ start: originalDate })).status, 400);
    assert.equal((await restore({ end: originalDate })).status, 400);
    assert.equal((await restore({})).status, 204);
    assert.equal((await restore({})).status, 409);
  }

  await f.now("2026-10-17T01:00:00Z");
  const board = await f.board(restoredStart);
  assert.deepEqual(board.endedRecurringPlans, []);
  assert.equal(board.statistics.completedPlans, 2);
  for (const { plan, route, taskId } of plans) {
    const current = board.recurringPlans.find((entry) => entry.id === plan.id);
    assert.equal(current?.start, restoredStart);
    assert.equal(current?.end, restoredEnd);
    assert.equal(current?.completed, 0);
    const history = await (await f.send("GET", `${route}/records`)).json();
    assert.deepEqual(
      history.records.map(({ date }) => date),
      [restoredStart, restoredEnd],
    );
    const [daily] = board.buckets.today.filter(
      (item) => item.recurringId === plan.id,
    );
    assert.equal(daily.date, restoredStart);
    assert.equal(
      (
        await f.send("DELETE", `/api/tasks/${daily.id}`, {
          version: daily.version,
        })
      ).status,
      204,
    );
    const trashed = (await f.board(restoredStart)).trash.find(
      (item) => item.id === daily.id,
    );
    assert.equal(
      (
        await f.send("POST", `/api/trash/${daily.id}/restore`, {
          version: trashed.version,
          bucket: "week",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await f.send("POST", `/api/trash/${daily.id}/restore`, {
          version: trashed.version,
        })
      ).status,
      204,
    );
    assert.equal(
      (
        await f.db
          .prepare("SELECT done FROM tasks WHERE id=?")
          .bind(taskId)
          .first()
      ).done,
      1,
    );
  }
});

test("a three-day task can move to Today and change importance on its last day", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const original = await f.create("three", "2026-10-11", "第三天收尾");
  const displayed = (await f.board()).buckets.today.find(
    (v) => v.id === original.id,
  );
  assert.equal(displayed.bucket, "three");
  const r = await f.send("PATCH", `/api/tasks/${original.id}`, {
    version: displayed.version,
    bucket: "today",
    date: "2026-10-13",
    importance: 4,
  });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal((await r.json()).importance, 4);
  const task = (await f.board()).buckets.today.find(
    (v) => v.id === original.id,
  );
  assert.equal(task.importance, 4);
  assert.equal(task.date, "2026-10-13");
});

test("week tasks move independently by remaining days across month boundaries", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await f.now("2026-10-31T23:50:00+08:00");
  const first = await f.create("week", "2026-10-31", "先开始的任务");
  const moving = await f.create("today", "2026-10-31", "后移入周计划的任务");
  await f.now("2026-11-01T00:05:00+08:00");
  const response = await f.send("PATCH", `/api/tasks/${moving.id}`, {
    version: moving.version,
    bucket: "week",
  });
  assert.equal(response.status, 200, await response.clone().text());
  const second = await response.json();
  assert.deepEqual([first.date, second.date], ["2026-10-31", "2026-11-01"]);
  await f.now("2026-11-04T01:00:00Z");
  const edited = await f.send("PATCH", `/api/tasks/${first.id}`, {
    version: first.version,
    notes: "普通编辑不重置周期",
  });
  assert.equal(edited.status, 200, await edited.clone().text());
  assert.equal((await edited.json()).date, first.date);
  for (const [date, week, three, today, trash] of [
    ["2026-10-30", [], [], [], []],
    ["2026-10-31", [first.id], [], [], []],
    ["2026-11-01", [first.id, second.id], [], [], []],
    ["2026-11-04", [second.id], [first.id], [], []],
    ["2026-11-05", [], [first.id, second.id], [], []],
    ["2026-11-06", [], [second.id], [first.id], []],
    ["2026-11-07", [], [], [second.id], [first.id]],
    ["2026-11-08", [], [], [], [first.id, second.id]],
  ]) {
    const board = await f.board(date);
    const ids = (tasks) => tasks.map((task) => task.id).sort();
    assert.deepEqual(ids(board.buckets.week), week.sort(), date);
    assert.deepEqual(ids(board.buckets.three), three.sort(), date);
    assert.deepEqual(ids(board.buckets.today), today.sort(), date);
    assert.deepEqual(ids(board.trash), trash.sort(), date);
  }
});

for (const [bucket, oldStart, futureStart, file] of [
  ["week", "2026-12-07", "2026-12-14", "0029_rolling_week_plans.sql"],
  ["month", "2026-12-01", "2027-01-01", "0030_rolling_month_plans.sql"],
]) {
  test(`legacy ${bucket} plans recover an in-range Beijing start without moving reminders`, async (t) => {
    const f = await fixture(t);
    await f.now("2026-11-30T00:00:00Z");
    await f.setup();
    const moved = await f.create(bucket, oldStart, "周期内移入");
    const future = await f.create(bucket, futureStart, "预定日期");
    await f.now("2026-12-07T16:05:00Z");
    const created = await f.create(bucket, oldStart, "周期内创建");
    await f.db
      .prepare("UPDATE tasks SET updated_at=?, reminder_date=? WHERE id=?")
      .bind("2026-12-09T05:00:00Z", "2026-12-11", moved.id)
      .run();
    const migration = await readFile(
      new URL(`../migrations/${file}`, import.meta.url),
      "utf8",
    );
    await applyMigration(f.db, migration);
    const dated = (id) =>
      f.db
        .prepare(
          "SELECT scheduled_date, reminder_date, version FROM tasks WHERE id=?",
        )
        .bind(id)
        .first();
    assert.equal((await dated(created.id)).scheduled_date, "2026-12-08");
    assert.deepEqual(await dated(moved.id), {
      scheduled_date: "2026-12-09",
      reminder_date: "2026-12-11",
      version: moved.version + 1,
    });
    assert.equal((await dated(future.id)).scheduled_date, futureStart);
  });
}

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
  assert.equal(rows[0].scheduled_date, "2026-10-14");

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

test("historical inactive revisions remain outside the check-in calendar", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const created = await f.send("POST", "/api/recurring", {
    title: "曾经暂停的计划",
    start: "2026-10-13",
    end: "2026-10-16",
  });
  assert.equal(created.status, 201);
  const plan = await created.json();
  const route = `/api/recurring/${plan.id}`;
  await seedInactiveRecurringPlan(f.db, plan.id, "paused", "2026-10-14");
  await seedInactiveRecurringPlan(f.db, plan.id, "active", "2026-10-15");
  await f.now("2026-10-15T01:00:00Z");
  for (const date of ["2026-10-13", "2026-10-15"]) {
    assert.equal(
      (await f.send("POST", `${route}/checkin`, { date, done: true })).status,
      200,
    );
  }
  assert.equal(
    (await f.send("POST", `${route}/checkin`, { date: "2026-10-14" })).status,
    400,
  );
  const records = await f.send("GET", `${route}/records`);
  assert.equal(records.status, 200);
  const history = await records.json();
  assert.deepEqual(
    history.records.map(({ date, status }) => [date, status]),
    [
      ["2026-10-13", "completed"],
      ["2026-10-15", "completed"],
      ["2026-10-16", "upcoming"],
    ],
  );
  assert.equal(history.missedDays, 0);
  assert.equal(history.currentStreak, 2);
  assert.equal(history.longestStreak, 2);
});

test("recurring plans enter the recycle bin at the configured cutoff", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const cutoff = await f.send("PUT", "/api/settings/recurring-cutoff", {
    cutoffTime: "10:00",
  });
  assert.equal(cutoff.status, 200);
  const created = await f.send("POST", "/api/recurring", {
    title: "一天的持久计划",
    start: "2026-10-13",
    end: "2026-10-13",
  });
  assert.equal(created.status, 201);
  const plan = await created.json();

  await f.now("2026-10-14T01:59:59Z");
  const beforeCutoff = await f.board("2026-10-14");
  assert.deepEqual(
    beforeCutoff.recurringPlans.map(({ id }) => id),
    [plan.id],
  );
  assert.deepEqual(beforeCutoff.endedRecurringPlans, []);

  await f.now("2026-10-14T02:00:00Z");
  for (const date of ["2026-10-14", "2026-10-13"]) {
    const board = await f.board(date);
    assert.deepEqual(board.recurringPlans, []);
    assert.deepEqual(
      board.endedRecurringPlans.map(({ id }) => id),
      [plan.id],
    );
    assert.equal(board.endedRecurringPlans[0].missed, 1);
  }

  const checkin = await f.send("POST", `/api/recurring/${plan.id}/checkin`, {
    date: "2026-10-13",
    done: true,
  });
  assert.equal(checkin.status, 200);
  assert.equal((await checkin.json()).completedDays, 1);
  assert.equal(
    (await f.board("2026-10-14")).endedRecurringPlans[0].completed,
    1,
  );
});

test("trash deletion refuses a recurring plan that became active after a cutoff change", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const day = "2026-10-13";
  const created = await f.send("POST", "/api/recurring", {
    title: "换日后重新进行中的目标",
    start: day,
    end: day,
  });
  assert.equal(created.status, 201);
  const plan = await created.json();
  const route = `/api/recurring/${plan.id}`;
  const trashRoute = `/api/trash/recurring/${plan.id}`;
  const checkedIn = await f.send("POST", `${route}/checkin`, {
    date: day,
    done: true,
  });
  assert.equal(checkedIn.status, 200);
  const [record] = (await checkedIn.json()).records;

  const calendarDate = "2026-10-14";
  await f.now("2026-10-14T01:00:00Z");
  const [archived] = (await f.board(calendarDate)).endedRecurringPlans;
  assert.equal(archived.id, plan.id);
  assert.equal(
    (
      await f.send("PUT", "/api/settings/recurring-cutoff", {
        cutoffTime: "10:00",
      })
    ).status,
    200,
  );
  const [active] = (await f.board(calendarDate)).recurringPlans;
  assert.equal(active.id, archived.id);
  assert.equal(active.version, archived.version);

  const purge = () =>
    f.send("DELETE", trashRoute, { version: archived.version });
  assert.equal((await purge()).status, 409);
  assert.equal((await f.board(calendarDate)).recurringPlans[0].id, plan.id);
  const history = await f.send("GET", `${route}/records`);
  assert.equal(history.status, 200);
  assert.deepEqual((await history.json()).records, [record]);

  await f.now("2026-10-14T02:00:00Z");
  assert.equal(
    (await f.board(calendarDate)).endedRecurringPlans[0].id,
    plan.id,
  );
  assert.equal((await purge()).status, 204);
  assert.equal((await f.send("GET", `${route}/records`)).status, 404);
});

test("extending an expired goal returns it to the active list and keeps the history gap", async (t) => {
  const f = await fixture(t);
  await f.setup();
  let r = await f.send("POST", "/api/recurring", {
    title: "到期后续期",
    start: "2026-10-13",
    end: "2026-10-13",
  });
  const plan = await r.json();
  await f.now("2026-10-16T01:00:00Z");
  const expired = await f.board("2026-10-16");
  assert.equal(expired.endedRecurringPlans[0].id, plan.id);
  r = await f.send("PATCH", `/api/recurring/${plan.id}`, {
    version: plan.version,
    end: "2026-10-18",
  });
  assert.equal(r.status, 200);
  const extended = await f.board("2026-10-16");
  assert.equal(extended.recurringPlans[0].id, plan.id);
  assert.deepEqual(extended.endedRecurringPlans, []);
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

test("scheduled reminders skip trashed tasks and re-arm after a date change", async (t) => {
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
  const trashed = await createReminder("移入回收站后不再提醒");
  assert.equal(
    (
      await f.send("DELETE", `/api/tasks/${trashed.id}`, {
        version: trashed.version,
      })
    ).status,
    204,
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
