import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { applyMigration, fixture } from "./fixture.mjs";

const map = "/api/life-map";
const flags = map + "/flags";
const today = "2026-10-13";
const place = { title: "从山脚到山顶", targetOn: today, y: 0.55 };

async function json(f, method, path, body, expected = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, expected, await response.clone().text());
  if (expected !== 204) return response.json();
}

function diary(f, content) {
  return json(
    f,
    "POST",
    "/api/diary",
    {
      date: today,
      content,
      requestId: crypto.randomUUID().replaceAll("-", ""),
    },
    201,
  );
}

test("the private map persists target date order and flag edits, rejecting stale edits and deletes", async (t) => {
  const f = await fixture(t);
  for (const [method, path] of [
    ["GET", map],
    ["POST", flags],
    ["PATCH", flags + "/1"],
    ["DELETE", flags + "/1"],
  ])
    await json(f, method, path, undefined, 401);
  await f.setup();
  assert.deepEqual(await json(f, "GET", map), {
    flags: [],
    places: [],
    festivals: [],
  });
  const first = await json(f, "POST", flags, place, 201);
  const last = await json(
    f,
    "POST",
    flags,
    { ...place, title: "去看海", y: 1 },
    201,
  );
  const path = flags + "/" + first.id;
  const changes = {
    title: "登顶",
    targetOn: "2026-11-01",
    completedOn: "2026-10-12",
  };
  const edited = await json(f, "PATCH", path, {
    ...changes,
    version: first.version,
  });
  assert.deepEqual(edited, {
    ...first,
    ...changes,
    version: first.version + 1,
  });
  await json(f, "PATCH", path, { version: first.version, y: 0.3 }, 409);
  await json(f, "DELETE", path, { version: first.version }, 409);
  assert.deepEqual((await json(f, "GET", map)).flags, [last, edited]);
  await json(
    f,
    "PATCH",
    path,
    { version: edited.version, targetOn: "2026-10-12" },
    400,
  );
  const reopened = await json(f, "PATCH", path, {
    completedOn: null,
    version: edited.version,
  });
  assert.equal(reopened.completedOn, null);
  await json(f, "DELETE", path, { version: reopened.version }, 204);
  assert.deepEqual((await json(f, "GET", map)).flags, [last]);
});

test("only valid points, titles, completion dates and existing references can be saved", async (t) => {
  const f = await fixture(t);
  await f.setup();
  for (const invalid of [
    { title: "  " },
    { title: "山".repeat(161) },
    { targetOn: "2026-10-12" },
    { y: 1.02 },
    { targetOn: "2026-02-29" },
    { y: "0.8" },
    { targetOn: undefined },
    { completedOn: "2026-02-29" },
    { completedOn: "2026-10-14" },
    { taskId: "missing" },
    { completedOn: today, diaryId: 99 },
    { completedOn: today, diaryId: "1" },
  ])
    await json(f, "POST", flags, { ...place, ...invalid }, 400);
  await json(f, "PATCH", flags + "/42", { version: 1 }, 404);
  assert.deepEqual(await json(f, "GET", map), {
    flags: [],
    places: [],
    festivals: [],
  });
});

test("a completed flag cites a specific personal diary by id and never copies its content", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const first = await diary(f, "窗外的朝霞");
  const second = await diary(f, "山顶的晚霞");
  const created = await json(f, "POST", flags, place, 201);
  const path = flags + "/" + created.id;
  const cite = { diaryId: second.id, version: created.version };
  await json(f, "PATCH", path, cite, 400);
  const linked = await json(f, "PATCH", path, { ...cite, completedOn: today });
  assert.equal(linked.diaryDate, today);
  assert.equal(linked.diaryId, second.id);
  const moved = await json(f, "PUT", "/api/diary/" + second.id, {
    date: "2026-10-11",
    content: "换了一天",
    version: second.version,
  });
  const current = await json(f, "GET", map);
  assert.deepEqual(current.flags, [{ ...linked, diaryDate: moved.date }]);
  assert.deepEqual((await json(f, "GET", "/api/export")).lifeMap, current);
  const switched = await json(f, "PATCH", path, {
    diaryId: first.id,
    version: linked.version,
  });
  assert.equal(switched.diaryId, first.id);
  await json(f, "PUT", "/api/diary/" + first.id, {
    date: today,
    version: first.version,
    content: " \n　",
  });
  assert.equal((await json(f, "GET", map)).flags[0].diaryId, null);
  await json(
    f,
    "PATCH",
    path,
    { diaryId: first.id, version: switched.version },
    400,
  );
  const recited = await json(f, "PATCH", path, {
    diaryId: second.id,
    version: switched.version,
  });
  const unlinked = await json(f, "PATCH", path, {
    diaryId: null,
    version: recited.version,
  });
  assert.equal(unlinked.diaryId, null);
  await json(f, "DELETE", path, { version: unlinked.version }, 204);
  assert.deepEqual(
    (await json(f, "GET", "/api/diary/" + second.id)).note,
    moved,
  );
});

test("existing plans drive linked flags across Beijing midnight, reopening and trash without changing the plan", async (t) => {
  const f = await fixture(t, {}, 38);
  await f.setup();
  const plan = await f.create("week", today, "攀登一座山");
  const note = await diary(f, "登山记录");
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0039_life_map.sql", import.meta.url),
      "utf8",
    ),
  );
  await f.db
    .prepare(
      "INSERT INTO life_map_flags(title,x,y,task_id,diary_id) VALUES ('旧旗',.3,.5,?,?)",
    )
    .bind(plan.id, note.id)
    .run();
  await f.db
    .prepare(
      "INSERT INTO settings(key,value,updated_at) VALUES ('life_map_scene','moon',?)",
    )
    .bind(today)
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0049_life_map_timeline.sql", import.meta.url),
      "utf8",
    ),
  );
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0051_life_map_places.sql", import.meta.url),
      "utf8",
    ),
  );
  await migrateFestivals(f);
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0062_shelved_plans.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual((await json(f, "GET", map)).flags, []);
  assert.equal(
    await f.db
      .prepare("SELECT value FROM settings WHERE key='life_map_scene'")
      .first(),
    null,
  );
  assert.equal(
    (await json(f, "GET", "/api/diary/" + note.id)).note.content,
    note.content,
  );
  const task = "/api/tasks/" + plan.id;
  const original = await json(
    f,
    "POST",
    flags,
    { ...place, taskId: plan.id },
    201,
  );
  assert.equal(original.taskTitle, plan.title);
  assert.equal(original.completedOn, null);
  const path = flags + "/" + original.id;
  await json(
    f,
    "PATCH",
    path,
    { completedOn: today, version: original.version },
    400,
  );
  await f.now("2026-10-13T16:00:00Z");
  const done = await json(f, "PATCH", task, {
    version: plan.version,
    done: true,
  });
  const [reached] = (await json(f, "GET", map)).flags;
  assert.equal(reached.completedOn, "2026-10-14");
  await json(f, "PATCH", path, { y: 0.8, version: original.version }, 409);
  await json(f, "PATCH", path, { diaryId: note.id, version: reached.version });
  const undo = await json(f, "PATCH", task, {
    version: done.version,
    done: false,
  });
  const [pending] = (await json(f, "GET", map)).flags;
  assert.equal(pending.completedOn, null);
  assert.equal(pending.diaryId, note.id);
  const redone = await json(f, "PATCH", task, {
    version: undo.version,
    done: true,
  });
  await json(f, "POST", flags, place, 400);
  const other = await json(
    f,
    "POST",
    flags,
    { ...place, targetOn: "2026-10-14", taskId: plan.id },
    201,
  );
  assert.equal(other.completedOn, "2026-10-14");
  await json(
    f,
    "DELETE",
    flags + "/" + other.id,
    { version: other.version },
    204,
  );
  await json(f, "DELETE", task, { version: redone.version }, 204);
  const [kept] = (await json(f, "GET", map)).flags;
  assert.equal(kept.taskId, null);
  assert.equal(kept.completedOn, "2026-10-14");
  assert.equal(kept.diaryId, note.id);
});

test("a flag follows just the chosen daily check-in and can become a manual milestone", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const plan = await json(
    f,
    "POST",
    "/api/recurring",
    {
      title: "晨跑",
      start: today,
      end: "2026-10-17",
    },
    201,
  );
  const task = (await f.board()).buckets.today.find(
    (item) => item.recurringId === plan.id,
  );
  const original = await json(
    f,
    "POST",
    flags,
    { ...place, taskId: task.id },
    201,
  );
  const check = (date, done) =>
    json(f, "POST", `/api/recurring/${plan.id}/checkin`, { date, done });
  await f.now("2026-10-14T01:00:00Z");
  await check("2026-10-14", true);
  assert.deepEqual((await json(f, "GET", map)).flags, [original]);
  await check(today, true);
  const [reached] = (await json(f, "GET", map)).flags;
  assert.equal(reached.completedOn, "2026-10-14");
  const manual = await json(f, "PATCH", flags + "/" + reached.id, {
    taskId: null,
    version: reached.version,
  });
  assert.equal(manual.completedOn, reached.completedOn);
  assert.equal(manual.taskId, null);
  await check(today, false);
  assert.deepEqual((await json(f, "GET", map)).flags, [manual]);
});

test("places upgrade preserves flags, allows overlapping stays, exports and checks versions", async (t) => {
  const f = await fixture(t, {}, 50);
  const url = map + "/places";
  await json(f, "POST", url, {}, 401);
  await f.setup();
  const flag = await json(f, "POST", flags, place, 201);
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0051_life_map_places.sql", import.meta.url),
      "utf8",
    ),
  );
  const home = {
    name: "浙江省 · 杭州市",
    kind: "常住",
    startOn: "2020-01-01",
    endOn: null,
    address: "西湖区",
    memory: "第一份工作",
  };
  for (const changes of [
    { name: " " },
    { kind: "x" },
    { startOn: "2026-02-29" },
    { endOn: "2019-12-31" },
    { memory: "长".repeat(2001) },
  ])
    await json(f, "POST", url, { ...home, ...changes }, 400);
  const saved = await json(f, "POST", url, home, 201);
  assert.deepEqual(saved, { ...home, id: 1, version: 1 });
  const trip = await json(
    f,
    "POST",
    url,
    { ...home, name: "大理", kind: "旅行", startOn: today, endOn: today },
    201,
  );
  const path = url + "/" + saved.id;
  const changed = { ...home, version: 1, memory: "修改", endOn: today };
  const edit = await json(f, "PUT", path, changed);
  assert.deepEqual(edit, { ...changed, id: saved.id, version: 2 });
  await json(f, "PUT", path, changed, 409);
  await json(f, "DELETE", path, { version: 1 }, 409);
  await migrateFestivals(f);
  const current = { flags: [flag], places: [trip, edit], festivals: [] };
  assert.deepEqual(await json(f, "GET", map), current);
  assert.deepEqual((await json(f, "GET", "/api/export")).lifeMap, current);
  await json(f, "DELETE", path, { version: 2 }, 204);
  assert.deepEqual(await json(f, "GET", map), {
    flags: [flag],
    places: [trip],
    festivals: [],
  });
});

async function migrateFestivals(f) {
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0052_life_map_festivals.sql", import.meta.url),
      "utf8",
    ),
  );
}

test("festivals preserve the existing map, validate scenery, export and reject stale changes", async (t) => {
  const f = await fixture(t, {}, 51);
  const url = map + "/festivals";
  await json(f, "POST", url, {}, 401);
  await f.setup();
  const flag = await json(f, "POST", flags, place, 201);
  const stay = await json(
    f,
    "POST",
    map + "/places",
    {
      name: "杭州",
      kind: "常住",
      startOn: today,
      endOn: null,
    },
    201,
  );
  await migrateFestivals(f);
  const original = { flags: [flag], places: [stay], festivals: [] };
  assert.deepEqual(await json(f, "GET", map), original);
  const anniversary = {
    name: "纪念日",
    date: "2024-02-29",
    yearly: true,
    scene: "sampan",
    effect: "lantern",
  };
  for (const invalid of [
    { name: " " },
    { name: "a".repeat(33) },
    { date: "2026-02-29" },
    { yearly: "false" },
    { scene: "petals" },
    { effect: "sampan" },
  ]) {
    await json(f, "POST", url, { ...anniversary, ...invalid }, 400);
  }
  const saved = await json(f, "POST", url, anniversary, 201);
  assert.deepEqual(saved, { ...anniversary, id: 1, version: 1 });
  const path = url + "/" + saved.id;
  const changes = {
    name: "春游",
    date: today,
    yearly: false,
    scene: null,
    effect: null,
    version: saved.version,
  };
  const updated = await json(f, "PUT", path, changes);
  assert.deepEqual(updated, { ...changes, id: 1, version: 2 });
  await json(f, "PUT", path, changes, 409);
  await json(f, "DELETE", path, { version: 1 }, 409);
  const current = { ...original, festivals: [updated] };
  assert.deepEqual(await json(f, "GET", map), current);
  assert.deepEqual((await json(f, "GET", "/api/export")).lifeMap, current);
  await json(f, "DELETE", path, { version: 2 }, 204);
  assert.deepEqual(await json(f, "GET", map), original);
});
