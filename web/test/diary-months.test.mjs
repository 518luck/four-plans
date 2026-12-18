import assert from "node:assert/strict";
import test from "node:test";
import { diaryDays, diaryMonths } from "../src/diaryMonths.ts";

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
