import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { applyMigration, fixture } from "./fixture.mjs";

const base = "/api/health-records";
const date = "2026-10-13";
const sleep = {
  kind: "sleep",
  date,
  time: "07:20",
  bedtime: "23:40",
  quality: "很好",
  dream: "做了梦",
  energy: "精神好",
  awakenings: 0,
};
const mood = {
  kind: "mood",
  date,
  time: "08:05",
  mood: "平静",
  stress: "较低",
  factors: ["家庭", "工作"],
  note: "私人记录测试",
};
const meal = {
  kind: "meal",
  date,
  time: "08:30",
  meal: "早餐",
  food: "鸡蛋、苹果",
  tags: ["水果", "蛋白质"],
  fullness: "刚刚好",
  waterMl: 250,
};

async function read(f, end = date) {
  const r = await f.send("GET", base + "?end=" + end);
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  const data = await r.json();
  assert.equal(data.end, end);
  return data.records;
}
async function write(f, method, body, id, expected = 204) {
  const r = await f.send(method, base + (id ? "/" + id : ""), body);
  assert.equal(r.status, expected, await r.text());
}

test("private health records round-trip, sort by time, and stay out of plan exports", async (t) => {
  const f = await fixture(t);
  assert.deepEqual(await (await f.send("GET", "/api/health")).json(), {
    status: "ok",
  });
  assert.equal((await f.send("GET", base)).status, 401);
  await write(f, "POST", sleep, null, 401);
  await f.setup();
  assert.deepEqual(await read(f), []);
  for (const item of [
    meal,
    sleep,
    mood,
    { ...mood, time: "06:00", mood: "疲惫" },
    { ...meal, time: "08:35", meal: "加餐" },
  ])
    await write(f, "POST", item);
  const items = await read(f);
  assert.deepEqual(
    items.map(({ id, version, ...rest }) => rest),
    [
      { ...mood, time: "06:00", mood: "疲惫" },
      sleep,
      mood,
      meal,
      { ...meal, time: "08:35", meal: "加餐" },
    ],
  );
  assert.ok(
    !(await (await f.send("GET", "/api/export")).text()).includes(mood.note),
  );
  for (const entry of items) {
    const { id, version, ...fields } = entry;
    const update = { ...fields, date: "2026-10-06", version };
    await write(f, "PUT", update, id);
    await write(f, "PUT", update, id, 409);
    await write(f, "DELETE", { version }, id, 409);
    assert.deepEqual(await read(f, "2026-10-12"), [
      { ...update, id, version: version + 1 },
    ]);
    await write(f, "DELETE", { version: version + 1 }, id);
    assert.deepEqual(await read(f, "2026-10-12"), []);
  }
  assert.deepEqual(await read(f), []);
});

test("sleep is unique per wake date, including edits, and a week ends on Beijing today", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await write(f, "POST", sleep);
  await write(f, "POST", sleep, null, 409);
  await write(f, "POST", { ...sleep, date: "2026-10-07" });
  const [old, current] = await read(f);
  await write(f, "PUT", { ...sleep, version: old.version }, old.id, 409);
  assert.deepEqual(await read(f), [old, current]);
  await f.now("2026-10-13T16:00:00Z");
  assert.deepEqual(await (await f.send("GET", base)).json(), {
    end: "2026-10-14",
    records: [current],
  });
  await write(f, "POST", {
    kind: "sleep",
    date: "2026-10-14",
    bedtime: "00:01",
    time: "07:00",
  });
  const [, next] = await read(f, "2026-10-14");
  assert.equal(next.awakenings, null);
  assert.equal(next.quality, "");
});

test("reject malformed dates, times, missing values and invalid optional fields", async (t) => {
  const f = await fixture(t);
  await f.setup();
  for (const end of ["2026-02-29", "2026-10-14"])
    assert.equal((await f.send("GET", base + "?end=" + end)).status, 400);
  for (const invalid of [
    { ...sleep, date: "2026-10-14" },
    { ...meal, date: "2026-02-29" },
    { ...mood, time: "24:00" },
    { ...sleep, time: sleep.bedtime },
    { ...sleep, bedtime: "08:60" },
    { ...sleep, awakenings: -1 },
    { ...sleep, dream: "未知" },
    { ...mood, mood: "" },
    { ...mood, factors: ["无效"] },
    { ...mood, note: "a".repeat(301) },
    { ...meal, food: " " },
    { ...meal, tags: "蔬菜" },
    { ...meal, waterMl: 1.5 },
    { ...meal, kind: "unknown" },
  ])
    await write(f, "POST", invalid, null, 400);
  assert.deepEqual(await read(f), []);
});

test("0056 preserves previous data and initializes independent records", async (t) => {
  const f = await fixture(t, {}, 55);
  await f.setup();
  await f.send("POST", "/api/savings/assets", {
    name: "升级前",
    kind: "liquid",
    amountCents: 5300,
  });
  const before = await (await f.send("GET", "/api/savings")).json();
  assert.equal(before.assets[0].amountCents, 5300);
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0056_health_records.sql", import.meta.url),
      "utf8",
    ),
  );
  await write(f, "POST", meal);
  assert.equal((await read(f))[0].food, meal.food);
  assert.deepEqual(await (await f.send("GET", "/api/savings")).json(), before);
});
