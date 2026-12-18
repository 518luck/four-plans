import assert from "node:assert/strict";
import test from "node:test";
import { blogDays, blogMonths } from "../src/blogMonths.ts";

test("逐月跨年可逆，中间没有文章的年份也按自然月经过", () => {
  const range = blogMonths("2026-12-18", "2024-09-03");
  const start = range.index("2024-12");
  assert.equal(range.month(start + 1), "2025-01");
  assert.equal(range.month(range.index("2025-01") - 1), "2024-12");
  assert.equal(range.month(start + 13), "2026-01");
  for (let i = 0; i < 36; i++) assert.equal(range.index(range.month(i)), i);
});

test("拖动和单步越界都停在首尾年份内，边界外的月份不可选", () => {
  const range = blogMonths("2026-08-10", "2026-02-28");
  for (const offset of [1, 3, 15]) {
    assert.equal(range.contains(-offset), false);
    assert.equal(range.contains(11 + offset), false);
    assert.equal(range.month(range.clamp(-offset)), "2026-01");
    assert.equal(range.month(range.clamp(11 + offset)), "2026-12");
  }
  assert.equal(range.clamp(5.5), 5.5);
});

test("日盘按当月天数限制范围，保留拖动时的小数位置", () => {
  for (const [month, last] of [
    ["2024-02", 29],
    ["2026-02", 28],
    ["2026-04", 30],
    ["2026-12", 31],
  ]) {
    const days = blogDays(month);
    assert.equal(days.date(days.clamp(0)), month + "-01");
    assert.equal(days.clamp(12.5), 12.5);
    assert.equal(days.date(days.clamp(32)), month + "-" + last);
  }
});
