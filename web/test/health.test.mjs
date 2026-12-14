import assert from "node:assert/strict";
import { test } from "node:test";
import { sleepDuration, weekOverview, recordSummary } from "../src/health.ts";

test("sleep spans midnight or stays within the wake date, with exact minutes", () => {
  assert.deepEqual(sleepDuration("23:55", "07:00"), {
    compact: "7h05",
    label: "7 小时 5 分钟",
    overnight: true,
  });
  assert.deepEqual(sleepDuration("00:20", "08:20"), {
    compact: "8h",
    label: "8 小时",
    overnight: false,
  });
  assert.equal(sleepDuration("23:59", "00:00").label, "1 分钟");
  assert.equal(sleepDuration("08:00", "08:00").label, "");
});

test("seven days include leap day, missing values, latest mood and all meals", () => {
  const date = "2024-02-29";
  const records = [
    { kind: "sleep", date, time: "07:00", bedtime: "23:55" },
    { kind: "mood", date, time: "08:05", mood: "平静" },
    { kind: "meal", date, time: "08:30", meal: "早餐" },
    { kind: "meal", date, time: "12:30", meal: "午餐" },
    { kind: "mood", date, time: "12:35", mood: "放松" },
    { kind: "mood", date, time: "12:35", mood: "开心" },
  ];
  const days = weekOverview({ end: "2024-03-01", records });
  assert.equal(days.length, 7);
  assert.equal(days[0].date, "2024-02-24");
  assert.equal(days[5].date, date);
  assert.equal(days[5].sleep.compact, "7h05");
  assert.equal(days[5].mood, "开心");
  assert.equal(days[5].meals, 2);
  assert.deepEqual(days[6], {
    date: "2024-03-01",
    items: [],
    sleep: undefined,
    mood: undefined,
    meals: 0,
  });
  assert.equal(
    weekOverview({ end: "2026-01-02", records: [] })[0].date,
    "2025-12-27",
  );
});
test("card details distinguish zero awakenings and water from blank optional fields", () => {
  const sleep = {
    kind: "sleep",
    time: "06:30",
    bedtime: "22:45",
    quality: "不错",
    dream: "",
    energy: "",
    awakenings: 0,
  };
  const summary = recordSummary(sleep);
  assert.equal(summary.detail, "前一天 22:45 – 06:30");
  assert.deepEqual(summary.notes.filter(Boolean), ["不错", "夜醒 0 次"]);
  assert.deepEqual(
    recordSummary({ ...sleep, awakenings: null }).notes.filter(Boolean),
    ["不错"],
  );
  const meal = {
    kind: "meal",
    meal: "早餐",
    food: "香蕉",
    time: "07:10",
    fullness: "",
    tags: ["水果"],
    waterMl: 0,
  };
  assert.deepEqual(recordSummary(meal).notes.filter(Boolean), [
    "水果",
    "饮水 0 ml",
  ]);
  assert.deepEqual(
    recordSummary({ ...meal, waterMl: null }).notes.filter(Boolean),
    ["水果"],
  );
});
