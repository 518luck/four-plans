import { test } from "vitest";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";

test("board and daily statistics reject invalid dates even without tasks", async (t) => {
  const f = await fixture(t);
  await f.setup();
  for (const path of ["/api/board", "/api/statistics/day"]) {
    const response = await f.send("GET", path + "?date=2026-02-30");
    assert.equal(response.status, 400, path);
  }
});

test("custom deadlines drive placement without changing saved tasks", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const start = "2026-10-12";
  const deadline = "2026-10-20";
  const edited = [];
  for (const bucket of ["three", "week", "month"]) {
    const task = await f.create(bucket, start, bucket);
    const path = `/api/tasks/${task.id}`;
    for (const invalid of ["2026-10-12", "2026-10-32", null]) {
      const response = await f.send("PATCH", path, {
        version: task.version,
        deadline: invalid,
      });
      assert.equal(response.status, 400);
    }
    const saved = await f.send("PATCH", path, {
      version: task.version,
      deadline,
    });
    assert.equal(saved.status, 200, await saved.clone().text());
    const updated = await saved.json();
    assert.equal(updated.deadline, deadline);
    assert.equal(updated.date, start);
    assert.equal(updated.bucket, bucket);
    assert.equal(
      (await f.send("PATCH", path, { version: task.version, deadline })).status,
      409,
    );
    const renamed = await f.send("PATCH", path, {
      version: updated.version,
      title: `edited ${bucket}`,
      bucket,
      date: start,
    });
    assert.equal(renamed.status, 200, await renamed.clone().text());
    edited.push(await renamed.json());
  }

  for (const [date, placement] of [
    ["2026-10-13", "month"],
    ["2026-10-14", "week"],
    ["2026-10-17", "week"],
    ["2026-10-18", "three"],
    ["2026-10-19", "three"],
    ["2026-10-20", "today"],
  ]) {
    const { buckets } = await f.board(date);
    assert.equal(Object.values(buckets).flat().length, edited.length);
    for (const task of edited) {
      const visible = buckets[placement].find(({ id }) => id === task.id);
      assert.deepEqual(visible, task, date);
    }
  }
  await f.now("2026-10-21T00:00:00+08:00");
  const after = await f.board("2026-10-21");
  assert.deepEqual(
    after.trash.map(({ id }) => id).sort(),
    edited.map(({ id }) => id).sort(),
  );
  assert.ok(after.trash.every((task) => task.deadline === deadline));

  const [restoring] = edited;
  const restored = await f.send("POST", `/api/trash/${restoring.id}/restore`, {
    version: restoring.version,
    bucket: "week",
  });
  assert.equal(restored.status, 204);
  const lastDay = (await f.board("2026-10-27")).buckets.today;
  const restoredTask = lastDay.find(({ id }) => id === restoring.id);
  assert.equal(restoredTask?.date, "2026-10-21");
  assert.equal(restoredTask?.deadline, undefined);
});

test("自定义截止日改变显示分格后，拖回原格恢复默认期限并保留完成状态", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const date = "2026-10-13";
  const task = await f.create("week", date, "拖回周格");
  const path = `/api/tasks/${task.id}`;
  const shortened = await f.send("PATCH", path, {
    version: task.version,
    deadline: date,
  });
  assert.equal(shortened.status, 200);
  const completed = await f.send("PATCH", path, {
    version: (await shortened.json()).version,
    done: true,
  });
  assert.equal(completed.status, 200);
  const [shown] = (await f.board()).buckets.today;
  const moved = await f.send("PATCH", path, {
    version: shown.version,
    bucket: "week",
    date,
    deadline: "",
  });
  assert.equal(moved.status, 200, await moved.clone().text());
  const [saved] = (await f.board()).buckets.week;
  assert.equal(saved.id, task.id);
  assert.equal(saved.deadline, undefined);
  assert.equal(saved.done, true);
  assert.equal(saved.completedAt, shown.completedAt);
  assert.equal((await f.board("2026-10-19")).buckets.today[0]?.id, task.id);
});

test("deadline changes respect start dates and moving a plan starts the target bucket's default duration", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const date = "2026-10-13";
  const today = await f.create("today", date, "当天任务");
  const upcoming = await f.create("three", "2026-10-14", "明天开始");
  for (const task of [today, upcoming]) {
    const response = await f.send("PATCH", `/api/tasks/${task.id}`, {
      version: task.version,
      deadline: date,
    });
    assert.equal(response.status, 400);
  }
  const path = `/api/tasks/${upcoming.id}`;
  const extended = await f.send("PATCH", path, {
    version: upcoming.version,
    deadline: "2026-10-31",
  });
  assert.equal(extended.status, 200, await extended.clone().text());
  const moved = await f.send("PATCH", path, {
    version: (await extended.json()).version,
    bucket: "week",
    date,
  });
  assert.equal(moved.status, 200, await moved.clone().text());
  assert.equal((await moved.json()).deadline, undefined);
  assert.equal((await f.board("2026-10-19")).buckets.today[0]?.id, upcoming.id);
  assert.ok(
    (await f.board("2026-10-20")).trash.some(({ id }) => id === upcoming.id),
  );
});

test("持久计划在日期上限内只返回计划覆盖的打卡记录", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const response = await f.send("POST", "/api/recurring", {
    title: "最后两天",
    start: "9999-12-30",
    end: "9999-12-31",
  });
  assert.equal(response.status, 201);
  const plan = await response.json();
  assert.equal(plan.generated, 0);
  const history = await f.send("GET", `/api/recurring/${plan.id}/records`);
  assert.equal(history.status, 200);
  assert.deepEqual(
    (await history.json()).records.map(({ date }) => date),
    ["9999-12-30", "9999-12-31"],
  );
});

test("recurring tasks roll over at 08:00 Beijing time and keep the previous day's check-in", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const plans = [];
  for (const title of ["凌晨完成的任务", "漏打卡的任务"]) {
    const response = await f.send("POST", "/api/recurring", {
      title,
      start: "2026-10-13",
      end: "2026-10-15",
    });
    assert.equal(response.status, 201, await response.clone().text());
    plans.push(await response.json());
  }
  const firstDay = await f.board();
  assert.equal(firstDay.recurringCutoffTime, "08:00");
  for (const plan of plans) {
    assert.equal(plan.generated, 1);
    assert.deepEqual(
      plan,
      firstDay.recurringPlans.find((p) => p.id === plan.id),
    );
  }
  const previousTasks = firstDay.buckets.today;
  assert.equal(previousTasks.length, 2);
  const completedTask = previousTasks.find(
    (task) => task.recurringId === plans[0].id,
  );
  const ordinary = await f.create("today", "2026-10-14", "普通当天任务");

  await f.now("2026-10-14T07:59:59+08:00");
  const before = await f.board("2026-10-14");
  assert.equal(before.recurringDate, "2026-10-13");
  assert.deepEqual(
    before.buckets.today.map((task) => task.id).sort(),
    [...previousTasks.map((task) => task.id), ordinary.id].sort(),
  );
  assert.ok(before.recurringPlans.every((plan) => plan.missed === 0));
  const toggle = await f.send("PATCH", `/api/tasks/${completedTask.id}`, {
    done: true,
    version: completedTask.version,
  });
  assert.equal(toggle.status, 200, await toggle.clone().text());
  const nextDateCheckin = await f.send(
    "POST",
    `/api/recurring/${plans[0].id}/checkin`,
    {
      date: "2026-10-14",
      done: true,
    },
  );
  assert.equal(nextDateCheckin.status, 400);

  await f.now("2026-10-14T08:00:00+08:00");
  const after = await f.board("2026-10-14");
  assert.equal(after.recurringDate, "2026-10-14");
  assert.equal(after.buckets.today.length, 3);
  assert.ok(
    after.buckets.today.every(
      (task) => task.date === "2026-10-14" && !task.done,
    ),
  );
  assert.deepEqual(after.trash, []);
  assert.equal(
    after.recurringPlans.find((plan) => plan.id === plans[1].id).missed,
    1,
  );
  const history = await (
    await f.send("GET", `/api/recurring/${plans[0].id}/records`)
  ).json();
  assert.deepEqual(
    history.records.map(({ date, status }) => [date, status]),
    [
      ["2026-10-13", "completed"],
      ["2026-10-14", "pending"],
      ["2026-10-15", "upcoming"],
    ],
  );
});

test("a deleted check-in counts as missed after cutoff in both the card and history, even after purge", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const created = await f.send("POST", "/api/recurring", {
    title: "每日阅读",
    start: "2026-10-13",
    end: "2026-10-16",
  });
  const plan = await created.json();
  const [task] = (await f.board()).buckets.today;
  const remove = await f.send("DELETE", `/api/tasks/${task.id}`, {
    version: task.version,
  });
  assert.equal(remove.status, 204);

  async function checkMissed(expected) {
    const board = await f.board("2026-10-14");
    const history = await (
      await f.send("GET", `/api/recurring/${plan.id}/records`)
    ).json();
    assert.equal(history.missedDays, expected);
    assert.equal(board.recurringPlans[0].missed, expected);
    assert.equal(board.recurringPlans[0].completed, 0);
    return board;
  }
  await f.now("2026-10-14T07:59:00+08:00");
  await checkMissed(0);
  await f.now("2026-10-14T08:00:00+08:00");
  const { trash } = await checkMissed(1);
  const purge = await f.send("DELETE", `/api/trash/${task.id}`, {
    version: trash[0].version,
  });
  assert.equal(purge.status, 204);
  await checkMissed(1);
});

test("推迟换日时间后，已有打卡仍计入进度且只能撤销，不能提前重打", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const date = "2026-10-13";
  const plan = await (
    await f.send("POST", "/api/recurring", {
      title: "晨读",
      start: date,
      end: "2026-10-14",
    })
  ).json();
  const path = `/api/recurring/${plan.id}`;
  const checkin = (done) => f.send("POST", path + "/checkin", { date, done });
  assert.equal((await checkin(true)).status, 200);
  const saved = await f.send("PUT", "/api/settings/recurring-cutoff", {
    cutoffTime: "10:00",
  });
  assert.equal(saved.status, 200);

  const board = await f.board();
  assert.equal(board.recurringDate, "2026-10-12");
  assert.equal(board.recurringPlans[0].completed, 1);
  const history = await (await f.send("GET", path + "/records")).json();
  assert.equal(history.records[0].status, "completed");
  assert.equal(history.completedDays, 1);
  assert.equal(history.passedDays, 1);
  assert.equal(history.longestStreak, 1);
  assert.equal(history.currentStreak, 0);

  const undo = await checkin(false);
  assert.equal(undo.status, 200, await undo.clone().text());
  const updated = await undo.json();
  assert.equal(updated.records[0].status, "upcoming");
  assert.equal(updated.passedDays, 0);
  assert.equal(updated.completedDays, 0);
  assert.equal((await checkin(false)).status, 400);
  assert.equal((await checkin(true)).status, 400);

  await f.now("2026-10-13T10:00:00+08:00");
  assert.equal((await (await checkin(true)).json()).currentStreak, 1);
});

test("推迟换日时间后旧看板不能提前打卡，换日时可用同一版本完成", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const date = "2026-10-13";
  const created = await f.send("POST", "/api/recurring", {
    title: "晨读",
    start: date,
    end: "2026-10-14",
  });
  assert.equal(created.status, 201);
  const [task] = (await f.board()).buckets.today;
  const complete = () =>
    f.send("PATCH", `/api/tasks/${task.id}`, {
      version: task.version,
      done: true,
    });
  const saved = await f.send("PUT", "/api/settings/recurring-cutoff", {
    cutoffTime: "10:00",
  });
  assert.equal(saved.status, 200);
  assert.equal((await complete()).status, 400);
  assert.equal((await f.board()).recurringPlans[0].completed, 0);

  await f.now("2026-10-13T10:00:00+08:00");
  assert.equal((await complete()).status, 200);
  assert.equal((await f.board()).recurringPlans[0].completed, 1);
});

test("a saved recurring cutoff persists and changes the switch time to the minute", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const path = "/api/settings/recurring-cutoff";
  assert.equal(
    (await f.send("PUT", path, { cutoffTime: "24:00" })).status,
    400,
  );
  assert.equal((await f.board()).recurringCutoffTime, "08:00");
  const saved = await f.send("PUT", path, { cutoffTime: "06:45" });
  assert.equal(saved.status, 200, await saved.clone().text());

  for (const [time, expectedDate] of [
    ["06:44:59", "2026-10-13"],
    ["06:45:00", "2026-10-14"],
  ]) {
    await f.now(`2026-10-14T${time}+08:00`);
    const board = await f.board("2026-10-14");
    assert.equal(board.recurringCutoffTime, "06:45");
    assert.equal(board.recurringDate, expectedDate);
  }
  assert.equal(
    (await f.send("PUT", path, { cutoffTime: "00:00" })).status,
    200,
  );
  await f.now("2026-10-15T00:00:00+08:00");
  assert.equal((await f.board("2026-10-15")).recurringDate, "2026-10-15");
});

test("a scheduled single-day task previews in Three, becomes Today, then carries over", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const task = await f.create("today", "2026-10-16", "周五寄出样品");
  const scheduled = { id: task.id, bucket: "today", date: task.date };

  for (const [date, placement] of [
    ["2026-10-13", null],
    ["2026-10-14", "three"],
    ["2026-10-15", "three"],
    ["2026-10-16", "today"],
    ["2026-10-17", "trash"],
  ]) {
    await f.now(`${date}T00:05:00+08:00`);
    const board = await (await f.send("GET", "/api/board")).json();
    assert.equal(board.date, date);
    for (const [bucket, tasks] of Object.entries({
      ...board.buckets,
      trash: board.trash,
    })) {
      assert.deepEqual(
        tasks.map(({ id, bucket, date }) => ({ id, bucket, date })),
        bucket === placement ? [scheduled] : [],
        `${date} ${bucket}`,
      );
    }
    const details = await (await f.send("GET", "/api/statistics/day")).json();
    assert.deepEqual(
      details.uncompleted.map(({ id }) => id),
      placement === "today" ? [task.id] : [],
    );
  }
});

for (const [bucket, date] of [
  ["week", "2026-10-18"],
  ["month", "2026-10-31"],
]) {
  test(`${bucket} creation and explicit moves survive Beijing midnight refresh`, async (t) => {
    const f = await fixture(t);
    await f.setup();
    const day = Date.parse(`${date}T00:00:00+08:00`);
    for (const hour of [0, 1, 7, 8, 23]) {
      await f.now(new Date(day + hour * 3600000).toISOString());
      const created = await f.create(bucket, date, `凌晨新建 ${hour}`);
      const moving = await f.create("today", date, `凌晨移动 ${hour}`);
      const response = await f.send("PATCH", `/api/tasks/${moving.id}`, {
        version: moving.version,
        bucket,
        date,
      });
      assert.equal(response.status, 200, await response.clone().text());
      const board = await f.board(date);
      for (const task of [created, moving])
        assert.ok(
          board.buckets[bucket].some((item) => item.id === task.id),
          `${bucket} ${hour}:00 Beijing operation must stay in selected bucket`,
        );
    }
  });
}

for (const date of ["2026-10-16", "2026-10-18", "2026-10-25", "2026-10-31"]) {
  test(`daily unfinished details match today's board on ${date}`, async (t) => {
    const f = await fixture(t);
    await f.setup();
    const threeStart = new Date(Date.parse(`${date}T00:00:00Z`) - 2 * 86400000)
      .toISOString()
      .slice(0, 10);
    await f.create("today", date, "今天行动");
    await f.create("three", threeStart, "三天收尾");
    await f.create("week", date, "本周目标");
    await f.create("month", date, "本月目标");
    await f.now(`${date}T01:00:00Z`);
    const board = await f.board(date);
    const response = await f.send("GET", `/api/statistics/day?date=${date}`);
    assert.equal(response.status, 200);
    const detail = await response.json();
    const expected = board.buckets.today
      .filter((task) => !task.done)
      .map((task) => task.id)
      .sort();
    assert.deepEqual(
      detail.uncompleted.map((task) => task.id).sort(),
      expected,
    );
    assert.equal(detail.total, expected.length);
    assert.deepEqual(
      detail.uncompleted.map((task) => task.title).sort(),
      ["今天行动", "三天收尾"].sort(),
    );
  });
}

test("completed goals keep their bucket while later completion preserves historical unfinished details", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const week = await f.create("week", "2026-10-12", "周目标");
  const today = await f.create("today", "2026-10-18", "当天目标");
  await f.now("2026-10-18T01:00:00Z");
  assert.equal(
    (
      await f.send("PATCH", `/api/tasks/${week.id}`, {
        version: week.version,
        done: true,
      })
    ).status,
    200,
  );
  await f.now("2026-10-19T01:00:00Z");
  assert.equal(
    (
      await f.send("PATCH", `/api/tasks/${today.id}`, {
        version: today.version,
        done: true,
      })
    ).status,
    200,
  );
  const response = await f.send("GET", "/api/statistics/day?date=2026-10-18");
  assert.equal(response.status, 200);
  const detail = await response.json();
  assert.equal(
    detail.completed.find((task) => task.id === week.id).bucket,
    "week",
  );
  assert.equal(
    detail.uncompleted.find((task) => task.id === today.id).bucket,
    "today",
  );
});

for (const [bucket, lastDay, expired] of [
  ["three", "2026-11-01", "2026-11-02"],
  ["month", "2026-11-28", "2026-11-29"],
]) {
  test(`${bucket} tasks started one day apart expire one day apart`, async (t) => {
    const f = await fixture(t);
    await f.setup();
    const first = await f.create(bucket, "2026-10-30", "较早加入");
    const second = await f.create(bucket, "2026-10-31", "较晚加入");
    assert.equal(first.date, "2026-10-30");
    assert.equal(second.date, "2026-10-31");
    let board = await f.board(lastDay);
    assert.deepEqual(
      board.buckets.today.map((task) => task.id),
      [first.id],
    );
    assert.deepEqual(
      board.buckets.three.map((task) => task.id),
      [second.id],
    );
    assert.deepEqual(board.buckets.month, []);
    assert.deepEqual(board.buckets.week, []);
    assert.deepEqual(board.trash, []);
    board = await f.board(expired);
    assert.deepEqual(
      board.buckets.today.map((task) => task.id),
      [second.id],
    );
    assert.deepEqual(
      board.trash.map((task) => task.id),
      [first.id],
    );
  });
}
