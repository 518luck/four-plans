import { readFile } from "node:fs/promises";
import { handbookParagraphs } from "../src/healthHandbook.ts";
import { localBook, missingBooks } from "../src/healthBooks.ts";
import {
  chineseOriginals,
  handbook,
  healthLibrary,
} from "../src/healthLibrary.ts";
import {
  metricRecords,
  reportMetric,
  reportRange,
  reportRows,
} from "../src/healthMetrics.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dailySummary,
  dailyValue,
  healthGroups,
  recordsFor,
  sleepDuration,
  weekOverview,
  recordSummary,
} from "../src/health.ts";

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
  assert.equal(dailyValue(days[5].items, "sleep"), "7h05");
  assert.equal(dailyValue(days[5].items, "mood"), "开心");
  assert.equal(dailyValue(days[5].items, "meal"), "2 次");
  assert.deepEqual(days[6], { date: "2024-03-01", items: [] });
  assert.equal(dailyValue(days[6].items, "sleep"), "—");
  assert.equal(
    weekOverview({ end: "2026-01-02", records: [] })[0].date,
    "2025-12-27",
  );
});
test("daily summaries omit missing values and include units for recorded totals", () => {
  const items = [
    { kind: "meal", waterMl: 0 },
    { kind: "exercise", values: { minutes: 25 } },
    { kind: "exercise", values: { minutes: 30 } },
  ];
  assert.equal(dailySummary(items, "sleep"), undefined);
  assert.equal(dailySummary(items, "meal"), "1 次");
  assert.equal(dailySummary(items, "water"), "0 ml");
  assert.equal(dailySummary(items, "exercise"), "55 分钟");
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

test("four groups cover twelve distinct dimensions with water in diet and no quit tracking", () => {
  const keys = Object.values(healthGroups).flat();
  assert.equal(Object.keys(healthGroups).length, 4);
  assert.equal(keys.length, 12);
  assert.equal(new Set(keys).size, 12);
  assert.ok(!keys.includes("quit"));
});

test("daily reading covers every dimension and indexes all 66 handbook entries once", () => {
  const kinds = Object.values(healthGroups).flat();
  assert.deepEqual(Object.keys(healthLibrary).sort(), kinds.sort());
  const urls = new Set([handbook]);
  const numbers = [];
  for (const kind of kinds) {
    const { sections, sources, topics } = healthLibrary[kind];
    assert.ok(sections.length && sources.length && topics.length, kind);
    for (const [, url] of sources) urls.add(url);
    for (const [number, page, subject] of topics) {
      assert.ok(subject && Number.isInteger(page) && page >= 1 && page <= 56);
      numbers.push(number);
    }
  }
  assert.equal(urls.size, 30);
  assert.deepEqual(
    numbers.sort((a, b) => a - b),
    Array.from({ length: 66 }, (_, i) => i + 1),
  );
});

test("Chinese originals persist across page visits and only missing books retry", async (t) => {
  const urls = [
    handbook,
    ...Object.values(healthLibrary).flatMap(({ sources }) =>
      sources
        .map(([, url]) => url)
        .filter((url) => url.startsWith("https://www.who.int/zh/")),
    ),
  ];
  assert.deepEqual(chineseOriginals, new Set(urls));
  assert.equal(chineseOriginals.size, 17);

  const storage = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });

  const [, article] = urls;
  const paragraphs = [{ text: "条目", entry: 1 }];
  const reading = {
    title: "标题",
    sections: [{ question: "问题", body: "<p>段落</p>" }],
  };
  const unavailable = async () => {
    throw new Error("offline");
  };
  const download = localBook(handbook, async () => paragraphs);
  assert.deepEqual(await localBook(handbook, unavailable), paragraphs);
  await download;
  await assert.rejects(localBook(article, unavailable), /offline/);
  assert.deepEqual(missingBooks([handbook, article]), [article]);
  await localBook(article, async () => reading);
  assert.deepEqual(missingBooks([handbook, article]), []);
  const reloaded = await import("../src/healthBooks.ts?reload");
  assert.deepEqual(await reloaded.localBook(article, unavailable), reading);
  assert.deepEqual(await reloaded.localBook(handbook, unavailable), paragraphs);
  storage.clear();
  assert.equal(missingBooks(chineseOriginals).length, 17);
});

test("all English publications have Chinese text with distinct titles, medical terms and units", async () => {
  const translations = new Map();
  for (const { sources } of Object.values(healthLibrary)) {
    for (const [, url, key] of sources) {
      if (url.startsWith("https://www.who.int/zh/")) {
        assert.equal(key, undefined);
        continue;
      }
      assert.ok(key, url);
      if (translations.has(url)) assert.equal(translations.get(url), key);
      translations.set(url, key);
    }
  }
  assert.equal(translations.size, 13);
  assert.equal(new Set(translations.values()).size, 13);
  const texts = new Map();
  for (const key of translations.values()) {
    const text = await readFile(
      new URL("../src/health-zh/" + key + ".md", import.meta.url),
      "utf8",
    );
    assert.match(text, /^# .*\p{Script=Han}/u, key);
    assert.match(text, /^## /m, key);
    texts.set(key, text);
  }
  assert.match(texts.get("sleep"), /4～12 个月 \| 12～16 小时，含小睡/);
  assert.match(texts.get("intensity"), /3～5.9 MET.*6.0 MET/);
  assert.match(texts.get("pressure"), /SMBP[^]*毫米汞柱（mm Hg）/);
  assert.match(texts.get("carbon-monoxide"), /一氧化碳（CO）[^]*超过 20 英尺/);
  assert.match(
    texts.get("antibiotics"),
    /UTI[^]*艰难梭菌感染（C\. diff infection）/,
  );
});

test("handbook preserves wrapped text, headings and references and indexes the exact entry", () => {
  const line = (text, x = 90, height = 14) => ({ text, x, height });
  const pages = [
    [
      line("1"),
      line("标题", 160, 22),
      line("1. 第一条", 117),
      line("前半段", 114),
    ],
    [
      line("2"),
      line("后半段"),
      line("2.5 千米", 114),
      line("2. 第二条", 117),
      ...Array.from({ length: 64 }, (_, i) => line(i + 3 + "．条目", 117)),
      line("参考文献", 160, 16),
      line("[1] 出处"),
      line("续行"),
      line("[2] 出处"),
    ],
  ];
  const result = handbookParagraphs(pages);
  assert.equal(result[0].heading, true);
  assert.equal(result[2].text, "前半段后半段");
  assert.equal(result[3].entry, undefined);
  assert.equal(result[4].entry, 2);
  assert.equal(result.at(-4).entry, 66);
  assert.equal(result.at(-2).text, "[1] 出处续行");
  assert.throws(() => handbookParagraphs(pages.slice(0, 1)), /条目/);
});

test("water and stress include earlier meal and mood data once, filtering blank entries", () => {
  const items = [
    { kind: "meal", waterMl: 0, date: "2026-10-01" },
    { kind: "meal", waterMl: null, date: "2026-10-02" },
    { kind: "meal", waterMl: 150, date: "2026-10-03" },
    { kind: "water", values: { amount: 250 }, date: "2026-10-03" },
    { kind: "mood", stress: "较高" },
    { kind: "mood", stress: "" },
    { kind: "stress", values: { stress: "中等" } },
  ];
  assert.equal(reportMetric(items, "water"), "200 ml");
  assert.equal(dailyValue(items.slice(0, 1), "water"), "0");
  assert.equal(dailyValue(items.slice(1, 2), "water"), "—");
  assert.equal(dailyValue(items.slice(2), "water"), "400");
  assert.equal(recordsFor(items, "stress").length, 2);
  assert.equal(dailyValue(items, "stress"), "中等");
  assert.equal(reportMetric(items, "stress"), "并列");
});

test("reports compare real values, ignore missing measurements, and keep individual history", () => {
  const items = [
    { kind: "body", values: { weight: 60.5 } },
    { kind: "body", values: { weight: 61.5, pulse: 65 } },
    { kind: "body", values: { energy: "精神好" } },
    { kind: "connection", values: { lonely: "低" } },
    { kind: "connection", values: { belonging: "中" } },
    { kind: "exercise", values: { minutes: 30 } },
    { kind: "exercise", values: { minutes: 45 } },
    { kind: "sleep", bedtime: "23:00", time: "06:00" },
    { kind: "sleep", bedtime: "00:00", time: "08:00" },
  ];
  assert.equal(reportMetric(items, "weight"), "61 kg");
  assert.equal(reportMetric(items, "pulse"), "65 次/分");
  assert.equal(metricRecords(items, "pulse").length, 1);
  assert.equal(reportMetric(items, "lonely"), "低");
  assert.equal(reportMetric(items, "belonging"), "中");
  assert.equal(reportMetric(items, "satisfaction"), "—");
  assert.equal(reportMetric(items, "exercise"), "75 分");
  assert.equal(reportMetric(items, "sleep"), "7h30");
});
test("reports include leap days, partial current periods and empty months", () => {
  const today = "2026-03-06";
  assert.deepEqual(reportRange("2024-02-01", today, "month"), {
    start: "2024-02-01",
    end: "2024-02-29",
  });
  assert.equal(reportRange("2026-03-01", today, "month").end, today);
  assert.equal(reportRange("2026-01-01", today, "week").start, "2025-12-26");
  const { start, end } = reportRange("2026-01-01", today, "year");
  assert.equal(end, today);
  assert.deepEqual(
    reportRows([{ date: today }], start, end, "year").map(
      (r) => r.items.length,
    ),
    [0, 0, 1],
  );
});
