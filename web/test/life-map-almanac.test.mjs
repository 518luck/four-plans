import test from "node:test";
import assert from "node:assert/strict";
import {
  almanacDay,
  calendarLabels,
  festivalMarkers,
} from "../src/life-map/almanac.ts";
import { dayNumber, isoDate } from "../src/life-map/geometry.ts";
import notices from "../src/life-map/holidayData.json" with { type: "json" };

test("lunar festivals use regular months, including a 29-day New Year's Eve", () => {
  for (const [iso, lunar, festival] of [
    ["2024-02-09", "腊月三十", "除夕"],
    ["2025-01-28", "腊月廿九", "除夕"],
    ["2026-02-16", "腊月廿九", "除夕"],
    ["2026-02-17", "正月初一", "春节"],
    ["2027-02-06", "正月初一", "春节"],
    ["2027-06-09", "五月初五", "端午节"],
    ["2027-09-15", "八月十五", "中秋节"],
    ["2025-07-25", "闰六月初一"],
    ["2033-12-22", "闰十一月初一"],
    ["2009-06-27", "闰五月初五"],
  ]) {
    const entry = almanacDay(iso);
    assert.equal(entry.lunar, lunar, iso);
    assert.deepEqual(entry.festivals, festival ? [festival] : [], iso);
  }
});

test("names agree on the calendar and map, including coincident festivals", () => {
  assert.deepEqual(calendarLabels(almanacDay("2026-04-05"), []), ["清明节"]);
  assert.deepEqual(calendarLabels(almanacDay("2026-12-22"), ["生日"]), [
    "生日",
    "冬至",
  ]);
  assert.deepEqual(
    calendarLabels(almanacDay("2020-10-01"), ["国庆节", "相聚"]),
    ["国庆节", "中秋节", "相聚"],
  );
  const start = dayNumber("2027-02-04");
  assert.deepEqual(festivalMarkers(start + 0.1, start + 3.8), [
    { day: start + 1, name: "除夕" },
    { day: start + 2, name: "春节" },
  ]);
});

test("tables cover entire years and never extrapolate lunar days", () => {
  assert.equal(almanacDay("1900-12-31").lunar, "");
  assert.equal(almanacDay("2101-01-01").lunar, "");
  for (let year = 1901; year <= 2100; year++) {
    const terms = new Set();
    const dates = [];
    for (
      let n = dayNumber(year + "-01-01");
      n < dayNumber(year + 1 + "-01-01");
      n++
    ) {
      const { term, festivals, short } = almanacDay(isoDate(n));
      assert.ok(short);
      if (term) terms.add(term);
      if (festivals.includes("春节") || festivals.includes("除夕"))
        dates.push(n);
    }
    assert.equal(terms.size, 24, String(year));
    assert.deepEqual(dates, [dates[0], dates[0] + 1], String(year));
  }
});

test("work and leave are independent of the lunar day and may span calendar years", () => {
  assert.ok(notices[2023].off.includes("2022-12-31"));
  assert.ok(!notices[2024].off.includes("2024-02-09"));
  assert.ok(notices[2026].off.includes("2026-02-15"));
  assert.deepEqual(almanacDay("2026-02-15").festivals, []);
  assert.deepEqual(notices[2027].work, [
    "2027-01-31",
    "2027-02-14",
    "2027-05-08",
    "2027-09-26",
    "2027-10-09",
  ]);
  for (const { off, work } of Object.values(notices))
    assert.equal(new Set([...off, ...work]).size, off.length + work.length);
});
