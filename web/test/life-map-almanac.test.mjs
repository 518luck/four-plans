import test from "node:test";
import assert from "node:assert/strict";
import {
  almanacDay,
  calendarLabels,
  festivalMarkers,
} from "../src/life-map/almanac.ts";
import { appendEdition } from "../src/life-map/annualAlmanac.ts";
import { almanac } from "../src/life-map/almanacData.ts";
import { almanacSource } from "../../shared/pmo.ts";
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
    ["2028-01-26", "正月初一", "春节"],
    ["2028-02-29", "二月初五"],
    ["1912-10-10", "九月初一"],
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

test("use Purple Mountain's Beijing dates, not historical footnotes", () => {
  assert.equal(new URL(almanacSource).hostname, "pmo.cas.cn");
  assert.equal(almanacDay("1824-08-07").term, "立秋");
  assert.equal(almanacDay("1928-06-21").term, "");
  assert.deepEqual(calendarLabels(almanacDay("1928-06-22"), []), [
    "端午节",
    "夏至",
  ]);
  assert.equal(almanacDay("2028-02-19").term, "雨水");
});

test("stop at the published February, leaving Gregorian and personal entries intact", () => {
  const last = Number(Object.keys(almanac).at(-1));
  assert.ok(last >= 2028);
  assert.equal(almanacDay("1820-12-31").lunar, "");
  assert.equal(almanacDay("1821-01-01").lunar, "十一月廿七");
  assert.deepEqual(almanacDay(last + "-03-01"), {
    lunar: "",
    short: "",
    term: "",
    festivals: [],
  });
  assert.deepEqual(calendarLabels(almanacDay(last + "-05-01"), ["纪念日"]), [
    "劳动节",
    "纪念日",
  ]);
  assert.equal(almanacDay(last + 1 + "-01-01").lunar, "");
  for (let year = 1821; year <= last; year++) {
    const terms = new Set();
    const dates = [];
    for (
      let n = dayNumber(year + "-01-01");
      n < dayNumber(year === last ? year + "-03-01" : year + 1 + "-01-01");
      n++
    ) {
      const { term, festivals, short } = almanacDay(isoDate(n));
      assert.ok(short);
      if (term) terms.add(term);
      if (festivals.includes("春节") || festivals.includes("除夕"))
        dates.push(n);
    }
    assert.equal(terms.size, year === last ? 4 : 24, String(year));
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

// Recreate the text layer of an annual edition from the verified day labels.
function edition(year) {
  const title = String(year).replace(/\d/g, (n) => "○一二三四五六七八九"[n]);
  let text = title + "年 日历资料\n中国科学院紫金山天文台编制";
  for (let m = 0; m < 14; m++) {
    text += "星期六";
    let terms = "";
    const count = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= count; d++) {
      const iso = new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
      const { short, term } = almanacDay(iso);
      text += d + short.replace("腊月", "十二月");
      if (term) terms += "【" + term + "】" + d + "日12时00分";
    }
    text += terms;
  }
  return text;
}

test("successive annual editions extend map and calendar through the following February", () => {
  let table = { 2024: almanac[2024] };
  for (const year of [2025, 2026, 2027]) {
    assert.equal(almanacDay(year + "-03-01", table).lunar, "");
    table = appendEdition(table, year, edition(year));
    assert.deepEqual(table[year], almanac[year]);
  }
  assert.equal(almanacDay("2028-02-29", table).lunar, "二月初五");
  assert.equal(almanacDay("2028-03-01", table).term, "");
  const midAutumn = dayNumber("2027-09-15");
  assert.deepEqual(festivalMarkers(midAutumn, midAutumn + 1, table), [
    { day: midAutumn, name: "中秋节" },
  ]);
});

test("wrong, incomplete or contradictory editions leave the verified months untouched", () => {
  const known = appendEdition({ 2025: almanac[2025] }, 2026, edition(2026));
  const before = structuredClone(known);
  const text = edition(2027);
  for (const broken of [
    text.replace("二○二七", "二○二八"),
    text.replace("紫金山天文台", "其他来源"),
    text.slice(0, text.lastIndexOf("星期六")),
    text.replace("小寒】5日", "小寒】6日"),
    text.replace("1廿四", "1廿五"),
    text.replace("大雪", "小雪"),
  ]) {
    assert.throws(() => appendEdition(known, 2027, broken));
    assert.deepEqual(known, before);
  }
  known[2027].months[1][0]++;
  assert.throws(() => appendEdition(known, 2027, text));
});
