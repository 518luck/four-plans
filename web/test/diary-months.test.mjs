// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { createDiaryTurn, diaryDays, diaryMonths } from "../src/diaryMonths.ts";

test("月盘在年末和年初双向连续滚动", () => {
  for (const year of [1969, 2025, 2026, 2030]) {
    const december = year + "-12";
    const january = year + 1 + "-01";
    assert.equal(diaryMonths.valueAt(diaryMonths.index(december) + 1), january);
    assert.equal(diaryMonths.valueAt(diaryMonths.index(january) - 1), december);
  }
});

test("日盘跨过大小月、闰日和年末时双向只走一格", () => {
  for (const [from, to] of [
    ["2024-02-28", "2024-02-29"],
    ["2024-02-29", "2024-03-01"],
    ["2026-02-28", "2026-03-01"],
    ["2026-11-30", "2026-12-01"],
    ["2026-12-31", "2027-01-01"],
  ]) {
    assert.equal(diaryDays.valueAt(diaryDays.index(from) + 1), to);
    assert.equal(diaryDays.valueAt(diaryDays.index(to) - 1), from);
  }
});

test("日盘连续拨动、反向和刹停只提交最后一次预览的日期", () => {
  const previews = [];
  const queries = [];
  const turn = createDiaryTurn((date) => previews.push(date));
  const select = (date) => queries.push(date);
  const stop = () => assert.fail("连续拨动日盘不应中断自身");
  const start = diaryDays.index("2026-12-18");
  for (const delta of [-1, -31, -180, -173]) {
    turn.begin(stop);
    turn.preview(diaryDays.valueAt(start + delta));
  }
  assert.deepEqual(previews, [
    "2026-12-17",
    "2026-11-17",
    "2026-06-21",
    "2026-06-28",
  ]);
  assert.deepEqual(queries, []);
  turn.commit(select);
  turn.commit(select);
  assert.deepEqual(queries, ["2026-06-28"]);
  assert.equal(previews.at(-1), null);
});

test("中途改拨另一圈会停止前一圈，直接跳转会取消未提交的读数", () => {
  const stopped = [];
  const queries = [];
  const turn = createDiaryTurn(() => {});
  const select = (date) => queries.push(date);
  turn.begin(() => stopped.push("月"));
  turn.preview("2026-11");
  turn.begin(() => stopped.push("日"));
  turn.preview("2026-11-04");
  assert.deepEqual(stopped, ["月"]);
  turn.commit(select);
  assert.deepEqual(queries, ["2026-11-04"]);

  turn.preview("2026-11-05");
  turn.cancel();
  turn.commit(select);
  assert.deepEqual(stopped, ["月", "日"]);
  assert.deepEqual(queries, ["2026-11-04"]);
});
