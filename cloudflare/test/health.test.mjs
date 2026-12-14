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

const dimensionExamples = {
  water: { amount: 250 },
  exercise: { activity: "步行", minutes: 30, intensity: "低" },
  body: {
    energy: "精神好",
    height: 170.5,
    weight: 68.5,
    systolic: 110,
    diastolic: 70,
    waist: 80,
    pulse: 68,
    symptoms: "身体感受",
  },
  stress: { stress: "较高", source: "工作", action: "散步", effect: "缓解了" },
  growth: {
    satisfaction: "满意",
    focus: "学习",
    reflection: "个人成长记录",
    next: "继续学习",
  },
  relationship: { person: "朋友", feeling: "愉快", note: "一起出门" },
  connection: { lonely: "低", belonging: "高", support: "参加活动" },
  habit: { habit: "用眼", minutes: 40 },
  environment: { context: "噪声", impact: "不适" },
  prevention: {
    event: "体检报告",
    name: "年度检查",
    place: "体检中心",
    note: "个人报告摘要",
  },
};

test("0057 retains all three original kinds, sleep uniqueness, IDs, versions and date index", async (t) => {
  const f = await fixture(t, {}, 56);
  await f.setup();
  for (const item of [sleep, mood, meal]) await write(f, "POST", item);
  const [first] = await read(f);
  await write(
    f,
    "PUT",
    { ...sleep, version: first.version, quality: "一般" },
    first.id,
  );
  const before = await read(f);
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0057_health_dimensions.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(await read(f), before);
  await write(f, "POST", sleep, null, 409);
  await write(f, "PUT", { ...sleep, version: first.version }, first.id, 409);
  await write(f, "PUT", { ...sleep, version: before[0].version }, first.id);
  await write(f, "POST", {
    date,
    time: "11:00",
    kind: "water",
    values: { amount: 150 },
  });
  assert.equal((await read(f)).length, 4);
  assert.ok(
    await f.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name='health_records_date'",
      )
      .first(),
  );
});

test("stale edits and deletes cannot reach IDs recycled by 0057", async (t) => {
  const f = await fixture(t, {}, 56);
  await f.setup();
  // 旧版写入使用数据库默认版本。删掉尾部两行，重建表时自增序号会回退。
  const legacyMeal = (food) =>
    f.db
      .prepare(
        "INSERT INTO health_records(date,time,kind,details) VALUES(?,'08:30','meal',?)",
      )
      .bind(date, JSON.stringify({ meal: "早餐", food }))
      .run();
  await legacyMeal("保留");
  await legacyMeal("已删甲");
  await legacyMeal("已删乙");
  const [kept, a, b] = await read(f);
  await write(f, "DELETE", { version: a.version }, a.id);
  await write(f, "DELETE", { version: b.version }, b.id);
  const migrate = async (name) =>
    applyMigration(
      f.db,
      await readFile(new URL("../migrations/" + name, import.meta.url), "utf8"),
    );
  await migrate("0057_health_dimensions.sql");
  await legacyMeal("升级后新增");
  await migrate("0058_health_record_versions.sql");
  await write(f, "POST", meal);
  const current = await read(f);
  assert.deepEqual(
    current.map((r) => r.id),
    [kept.id, a.id, b.id],
  );
  assert.deepEqual(
    current.map((r) => r.food),
    ["保留", "升级后新增", meal.food],
  );
  for (const { id, version } of [a, b]) {
    await write(f, "PUT", { ...meal, food: "旧窗口", version }, id, 409);
    await write(f, "DELETE", { version }, id, 409);
  }
  assert.deepEqual(await read(f), current);
  await write(f, "PUT", { ...meal, version: current[0].version }, kept.id);
  await write(f, "DELETE", { version: current[1].version }, a.id);
});

test("all additional health forms round-trip, update, and delete using their own version", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const samples = Object.entries(dimensionExamples).map(([kind, values]) => ({
    kind,
    date,
    time: "12:34",
    values,
  }));
  for (const sample of samples) await write(f, "POST", sample);
  const items = await read(f);
  assert.deepEqual(
    items.map(({ id, version, ...value }) => value),
    samples,
  );
  const exported = await (await f.send("GET", "/api/export")).text();
  assert.doesNotMatch(exported, /个人成长记录|个人报告摘要/);
  for (const [i, { id, version }] of items.entries()) {
    const changed = { ...samples[i], version, date: "2026-10-01" };
    await write(f, "PUT", changed, id);
    await write(f, "DELETE", { version }, id, 409);
    assert.deepEqual(await read(f, changed.date), [
      { ...changed, id, version: version + 1 },
    ]);
    await write(f, "DELETE", { version: version + 1 }, id);
  }
  assert.deepEqual(await read(f), []);
});

test("reports read only the selected dates, reject invalid dimensions, and exclude independent quit events", async (t) => {
  const f = await fixture(t);
  await f.setup();
  assert.equal(
    (
      await f.send("PUT", "/api/quit/profile", {
        startedAt: "2026-10-12T01:00:00Z",
        cigarettesPerDay: 10,
        pricePerPack: 20,
        cigarettesPerPack: 20,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await f.send("POST", "/api/quit/events", {
        kind: "craving",
        triggerTag: "饭后习惯",
        notes: "独立日志",
      })
    ).status,
    201,
  );
  assert.deepEqual(await read(f), []);
  const yearly = await (await f.send("GET", base + "?period=year")).json();
  assert.deepEqual(yearly.records, []);
  for (const [kind, values] of [
    ["body", {}],
    ["body", { systolic: 120 }],
    ["body", { weight: "60" }],
    ["water", { amount: 0 }],
    ["water", { amount: 2.5 }],
    ["exercise", { activity: "跑步", minutes: 1441 }],
    ["exercise", { minutes: 40 }],
    ["growth", { reflection: "    " }],
    ["habit", { habit: "戒烟" }],
    ["prevention", { name: "", event: "就诊" }],
    ["stress", { stress: "高" }],
    ["relationship", { person: "朋友", note: "a".repeat(301) }],
    ["connection", { something: "x" }],
    ["environment", null],
    ["quit", {}],
  ])
    await write(f, "POST", { date, time: "10:30", kind, values }, null, 400);
  for (const d of [
    "2025-12-31",
    "2026-01-01",
    "2026-09-30",
    "2026-10-01",
    "2026-10-12",
    date,
  ]) {
    await write(f, "POST", {
      date: d,
      time: "11:30",
      kind: "growth",
      values: { reflection: " 随笔 " },
    });
  }
  for (const [period, count] of [
    ["week", 1],
    ["month", 2],
    ["year", 4],
  ]) {
    const r = await f.send("GET", base + "?end=2026-10-12&period=" + period);
    const { records } = await r.json();
    assert.equal(records.length, count);
    assert.equal(records.at(-1).values.reflection, "随笔");
  }
  assert.equal((await f.send("GET", base + "?period=all")).status, 400);
});

test("the embedded Chinese collection needs login and reads without outbound requests", async (t) => {
  const urls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      urls.push(request.url);
      assert.equal(request.headers.get("cookie"), null);
      if (urls.length > 1) return new Response("unavailable", { status: 503 });
      return new Response("<p>Reading</p>", {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Set-Cookie": "site=external",
        },
      });
    },
  });
  const path = "/api/health-reading/";
  assert.equal((await f.send("GET", path + "library")).status, 401);
  assert.equal((await f.send("GET", path + "self-care")).status, 401);
  await f.setup();
  assert.equal((await f.send("GET", path + "handbook")).status, 404);
  assert.equal((await f.send("GET", path + "unknown")).status, 404);
  const library = await f.send("GET", path + "library");
  assert.equal(library.status, 200);
  assert.equal(library.headers.get("Cache-Control"), "no-store");
  assert.equal((await library.json()).fixture.sections[0].body, "示例段落");
  assert.deepEqual(urls, []);
  const html = await f.send("GET", path + "self-care?q=private");
  assert.equal(html.status, 200, await html.clone().text());
  assert.equal(html.headers.get("Content-Type"), "text/plain; charset=utf-8");
  assert.equal(html.headers.get("Set-Cookie"), null);
  assert.equal(await html.text(), "<p>Reading</p>");
  assert.deepEqual(urls, [
    "https://www.nimh.nih.gov/health/topics/caring-for-your-mental-health",
  ]);
  assert.equal((await f.send("GET", path + "self-care")).status, 502);
});
