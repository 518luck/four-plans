import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { applyMigration, fixture } from "./fixture.mjs";

test("普通计划按实际截止日次日零点或手动删除时间移入，编辑不改变时间", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const task = await f.create("week", "2026-10-13", "缩短期限");
  await f.send("PATCH", "/api/tasks/" + task.id, {
    version: 1,
    deadline: "2026-10-14",
  });
  const other = await f.create("month", "2026-10-13", "提前删除");
  await f.now("2026-10-14T15:59:59.000Z");
  assert.deepEqual((await f.board("2026-10-14")).trash, []);
  await f.now("2026-10-14T16:00:00.000Z");
  const [expired] = (await f.board("2026-10-15")).trash;
  assert.equal(expired.trashedAt, "2026-10-14T16:00:00.000Z");
  assert.equal(expired.deletedAt, undefined);
  const deletedAt = "2026-10-14T17:24:01.050Z";
  await f.now(deletedAt);
  assert.equal(
    (await f.send("DELETE", "/api/tasks/" + other.id, { version: 1 })).status,
    204,
  );
  await f.now("2026-10-14T19:00:00Z");
  for (const item of (await f.board("2026-10-15")).trash) {
    const edit = await f.send("PATCH", "/api/trash/" + item.id, {
      version: item.version,
      notes: "补充备注",
    });
    assert.equal(edit.status, 200);
  }
  const board = await f.board("2026-10-15");
  assert.equal(
    board.trash.find((item) => item.id === other.id).trashedAt,
    deletedAt,
  );
  assert.equal(
    board.trash.find((item) => item.id === task.id).trashedAt,
    expired.trashedAt,
  );
});

test("持久计划按换日时刻移入，修改换日时间保留既往记录，重新到期或移回时记新时间", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const changeCutoff = async (cutoffTime) =>
    assert.equal(
      (await f.send("PUT", "/api/settings/recurring-cutoff", { cutoffTime }))
        .status,
      200,
    );
  await changeCutoff("06:45");
  for (const end of ["2026-10-13", "2026-10-14"]) {
    assert.equal(
      (
        await f.send("POST", "/api/recurring", {
          title: end,
          start: "2026-10-13",
          end,
        })
      ).status,
      201,
    );
  }
  await f.now("2026-10-15T00:10:00Z");
  const entries = async () =>
    (await f.board("2026-10-15")).endedRecurringPlans.sort((a, b) =>
      a.end.localeCompare(b.end),
    );
  const [first, second] = await entries();
  assert.equal(first.trashedAt, "2026-10-13T22:45:00.000Z");
  assert.equal(second.trashedAt, "2026-10-14T22:45:00.000Z");
  await changeCutoff("09:30");
  assert.deepEqual(
    (await entries()).map((p) => p.trashedAt),
    [first.trashedAt],
  );
  await changeCutoff("07:00");
  assert.equal((await entries())[1].trashedAt, "2026-10-15T00:10:00.000Z");
  await changeCutoff("09:30");
  await f.now("2026-10-15T01:30:00Z");
  assert.equal((await entries())[1].trashedAt, "2026-10-15T01:30:00.000Z");
  const route = "/api/recurring/" + first.id;
  assert.equal(
    (await f.send("POST", route + "/shelve", { version: 1 })).status,
    204,
  );
  const moved = "2026-10-15T02:00:01.234Z";
  await f.now(moved);
  assert.equal(
    (await f.send("DELETE", route + "/shelve", { version: 2 })).status,
    204,
  );
  await f.now("2026-10-15T03:00:00Z");
  assert.equal(
    (await f.send("PATCH", route, { version: 3, notes: "编辑" })).status,
    200,
  );
  assert.equal((await entries())[0].trashedAt, moved);
  assert.equal(
    (
      await f.send("POST", route + "/restore", {
        version: 4,
        start: "2026-10-15",
        end: "2026-10-15",
      })
    ).status,
    204,
  );
  assert.equal(
    (await f.board("2026-10-15")).recurringPlans[0].trashedAt,
    undefined,
  );
});

test("升级只为旧回收站中已停止的持久计划补上时间", async (t) => {
  const f = await fixture(t, {}, 62);
  await f.setup();
  for (const title of ["已停止", "已搁置", "进行中"]) {
    const r = await f.send("POST", "/api/recurring", {
      title,
      start: "2026-10-13",
      end: "2026-10-17",
    });
    assert.equal(r.status, 201);
  }
  await f.db
    .prepare(
      "UPDATE recurring_plans SET status='stopped',shelved_at=CASE WHEN title='已搁置' THEN updated_at END WHERE title<>'进行中'",
    )
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0063_recurring_trash_time.sql", import.meta.url),
      "utf8",
    ),
  );
  const board = await f.board();
  assert.equal(
    board.endedRecurringPlans[0].trashedAt,
    "2026-10-13T01:00:00.000Z",
  );
  assert.equal(board.shelvedRecurringPlans[0].trashedAt, undefined);
  assert.equal(board.recurringPlans[0].trashedAt, undefined);
});
