import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { applyMigration, fixture } from "./fixture.mjs";

test("升级保留旧计划的过期和删除状态，搁置后可编辑、导出并重新安排", async (t) => {
  const f = await fixture(t, {}, 61);
  await f.setup();
  const tag = await (
    await f.send("POST", "/api/task-tags", { name: "工作", color: "#8B5CF6" })
  ).json();
  const task = await (
    await f.send("POST", "/api/tasks", {
      title: "评审意见",
      notes: "保留这句话",
      tagIds: [tag.id],
      date: "2026-10-09",
      bucket: "three",
    })
  ).json();
  const removed = await f.create("week", "2026-10-13", "已删除");
  await f.db
    .prepare("UPDATE tasks SET deleted_at=updated_at WHERE id=?")
    .bind(removed.id)
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0062_shelved_plans.sql", import.meta.url),
      "utf8",
    ),
  );
  const before = await f.board();
  assert.deepEqual(before.shelved, []);
  assert.equal(before.trash.length, 2);
  assert.equal(before.statistics.totalPlans, 1);
  const shelf = "/api/shelved/" + task.id;
  const move = () =>
    f.send("POST", "/api/tasks/" + task.id + "/shelve", {
      version: task.version,
    });
  assert.equal((await move()).status, 204);
  assert.equal((await move()).status, 409);
  const board = await (await f.send("GET", "/api/board?tagRelations=1")).json();
  assert.equal(board.taskTagRelations[0].status, "shelved");
  assert.equal(board.statistics.totalPlans, 0);
  assert.deepEqual(
    board.trash.map((item) => item.id),
    [removed.id],
  );
  const [saved] = board.shelved;
  assert.ok(saved.shelvedAt);
  assert.equal(saved.notes, task.notes);
  assert.deepEqual(saved.tagIds, [tag.id]);
  assert.equal(saved.date, task.date);
  assert.equal(
    (
      await f.send("DELETE", "/api/trash/" + task.id, {
        version: saved.version,
      })
    ).status,
    409,
  );
  const edited = await (
    await f.send("PATCH", shelf, { version: saved.version, notes: "原话补录" })
  ).json();
  const exported = await (await f.send("GET", "/api/export")).json();
  assert.deepEqual(exported.tasks, [edited]);
  assert.equal(
    (
      await f.send("POST", shelf + "/restore", {
        version: edited.version,
        bucket: "week",
      })
    ).status,
    204,
  );
  const active = await f.board();
  assert.equal(active.shelved.length, 0);
  assert.equal(active.buckets.week[0].date, active.date);
  assert.equal(active.buckets.week[0].notes, "原话补录");
  assert.equal(active.buckets.week[0].shelvedAt, undefined);
});

test("手动删除的普通计划可搁置，只有移回回收站才能彻底删除", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const task = await f.create("today", "2026-10-13", "备忘");
  const path = "/api/tasks/" + task.id;
  assert.equal((await f.send("DELETE", path, { version: 1 })).status, 204);
  assert.equal(
    (await f.send("POST", path + "/shelve", { version: 2 })).status,
    204,
  );
  const board = await f.board();
  assert.equal(board.trash.length, 0);
  assert.equal(board.shelved[0].deletedAt, undefined);
  assert.equal((await f.send("DELETE", path, { version: 3 })).status, 204);
  assert.ok((await f.board()).trash[0].deletedAt);
  assert.equal(
    (await f.send("DELETE", "/api/trash/" + task.id, { version: 4 })).status,
    204,
  );
  assert.deepEqual((await f.board()).trash, []);
});

test("到期的持久目标可整体搁置、移回回收站和重启，保留打卡记录", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const date = "2026-10-13";
  const plan = await (
    await f.send("POST", "/api/recurring", {
      title: "读书",
      start: date,
      end: date,
    })
  ).json();
  const route = "/api/recurring/" + plan.id;
  const move = (version, method = "POST") =>
    f.send(method, route + "/shelve", { version });
  assert.equal((await move(1)).status, 409);
  const daily = (await f.board()).buckets.today[0];
  assert.equal(
    (
      await f.send("POST", "/api/tasks/" + daily.id + "/shelve", {
        version: daily.version,
      })
    ).status,
    409,
  );
  await f.send("POST", route + "/checkin", { date, done: true });
  await f.now("2026-10-14T01:00:00Z");
  assert.equal((await move(1)).status, 204);
  const board = await f.board("2026-10-14");
  assert.equal(board.endedRecurringPlans.length, 0);
  assert.equal(board.shelvedRecurringPlans[0].completed, 1);
  assert.equal(
    (await f.send("DELETE", "/api/trash/recurring/" + plan.id, { version: 2 }))
      .status,
    409,
  );
  assert.equal((await move(2, "DELETE")).status, 204);
  assert.equal((await f.board()).endedRecurringPlans[0].status, "stopped");
  assert.equal((await move(3)).status, 204);
  assert.equal(
    (
      await f.send("POST", route + "/restore", {
        version: 4,
        start: "2026-10-14",
        end: "2026-10-15",
      })
    ).status,
    204,
  );
  const restored = await f.board("2026-10-14");
  assert.equal(restored.shelvedRecurringPlans.length, 0);
  assert.equal(restored.recurringPlans[0].id, plan.id);
  assert.equal(restored.statistics.completedPlans, 1);
  assert.equal(restored.buckets.today[0].recurringId, plan.id);
});
