import { guideGroups } from "../src/healthGuides.ts";
import {
  readingCount,
  readingGroups,
  dailyPicks,
} from "../src/healthArticles.ts";
import { readFile } from "node:fs/promises";
import { handbookParagraphs } from "../scripts/healthHandbook.ts";
import { readArticle } from "../src/healthBooks.ts";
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
import { test, vi } from "vitest";
import { loadArchived } from "../src/healthPublication.tsx";
import {
  dailySummary,
  dailyValue,
  healthGroups,
  recordsFor,
  sleepDuration,
  weekOverview,
  recordSummary,
} from "../src/health.ts";

test("综述撤回后编号复用或同篇发布新版时，不把新正文配到旧目录标题下", async () => {
  const article = {
    id: 1,
    title: "原综述",
    date: "2026-09-09",
    doi: "10.1002/14651858.CD100001.pub2",
  };
  const fetch = vi.spyOn(globalThis, "fetch");
  const read = (doi) => {
    fetch.mockResolvedValueOnce(
      Response.json({
        doi,
        pmid: "123",
        citation: "引文",
        paragraphs: ["正文"],
      }),
    );
    return loadArchived(article, new AbortController().signal);
  };
  assert.ok(await read(article.doi));
  await assert.rejects(read("10.1002/14651858.CD100002.pub2"), /综述已更新/);
  await assert.rejects(read("10.1002/14651858.CD100001.pub3"), /综述已更新/);
});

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
  assert.equal(dailySummary(days[5].items, "sleep"), "7h 05m");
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

test("one project collection covers all Chinese sources, without duplicates", () => {
  const urls = Object.values(healthLibrary).flatMap(({ sources }) =>
    sources
      .map(([, url]) => url)
      .filter((url) => url.startsWith("https://www.who.int/zh/")),
  );
  assert.deepEqual(chineseOriginals, new Set([handbook, ...urls]));
  assert.equal(chineseOriginals.size, 17);
  assert.match(handbook, /^https:\/\/www\.nhc\.gov\.cn\/.+\.pdf$/);
});

test("project import keeps question order, text and tables without page controls", () => {
  const document = new DOMParser().parseFromString(
    `<h1 class="qa-details__title">标题</h1><span>日期</span>
    <div class="sf-accordion__panel"><div class="sf-accordion__trigger-panel">问题</div>
    <div class="sf-accordion__content"><p>回答</p><script>ignored</script><button>分享</button></div></div>
    <div class="sf-accordion__panel"><div class="sf-accordion__trigger-panel">问题二</div>
    <div class="sf-accordion__content"><table><tr><td>数据</td></tr></table></div></div>`,
    "text/html",
  );
  assert.deepEqual(readArticle(document), {
    title: "标题",
    date: "日期",
    sections: [
      { question: "问题", body: "<p>回答</p>" },
      {
        question: "问题二",
        body: "<table><tbody><tr><td>数据</td></tr></tbody></table>",
      },
    ],
  });
  assert.throws(
    () =>
      readArticle(
        new DOMParser().parseFromString("<h1>错误页</h1>", "text/html"),
      ),
    /无法识别原文/,
  );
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

test("all dimensions have new articles and the directory counts each official source once", () => {
  const titles = new Set();
  const urls = [];
  for (const { name, stories, publications } of readingGroups) {
    const kinds = healthGroups[name];
    assert.equal(stories.length, kinds.length + 4);
    for (const kind of kinds) {
      assert.ok(stories.filter((s) => s.kind === kind).length >= 2);
      assert.ok(stories.some((s) => s.title === healthLibrary[kind].title));
    }
    for (const story of stories) {
      titles.add(story.title);
      assert.ok(story.sections.length >= 3);
      assert.ok(
        story.sections.every(([heading, text]) => heading && text.length >= 30),
      );
    }
    urls.push(...publications.map((p) => p.url));
  }
  assert.equal(titles.size, 28);
  assert.equal(urls.length, 29);
  assert.deepEqual(
    new Set(urls),
    new Set(
      Object.values(healthLibrary).flatMap((c) =>
        c.sources.map((source) => source[1]),
      ),
    ),
  );
  assert.equal(readingCount, 57);
});

test("daily picks change across New Year, covering all articles in each group before repeating", () => {
  const days = Array.from({ length: 9 }, (_, offset) => {
    const date = new Date(Date.UTC(2026, 11, 31 + offset))
      .toISOString()
      .slice(0, 10);
    const picks = dailyPicks(date);
    assert.deepEqual(dailyPicks(date), picks);
    assert.equal(picks.length, 4);
    return picks;
  });
  readingGroups.forEach(({ stories }, i) => {
    const series = days.map((day) => day[i]);
    assert.deepEqual(
      new Set(series.slice(0, stories.length)),
      new Set(stories),
    );
    assert.equal(series[0], series[stories.length]);
    assert.notEqual(series[0], series[1]);
  });
});

test("the twelve guides lead to institutional documents, independently of research updates", async () => {
  const guides = guideGroups.flatMap((group) => group.guides);
  for (const { name, guides } of guideGroups)
    assert.deepEqual(
      guides.map((guide) => guide.kind),
      healthGroups[name],
    );
  const [sleep, diet] = guides;
  assert.equal(sleep.url, "https://www.cdc.gov/sleep/about/index.html");
  assert.ok(sleep.headings.includes("怎样才能睡得更好？"));
  assert.equal(
    diet.url,
    "https://www.who.int/zh/news-room/fact-sheets/detail/healthy-diet",
  );
  assert.ok(diet.headings.includes("世卫组织关于健康饮食的指导"));
  for (const { kind, url, entry, translation, headings } of guides) {
    if (entry) {
      assert.equal(url, handbook);
      assert.ok(healthLibrary[kind].topics.some(([id]) => id === entry));
    } else if (translation) {
      const text = await readFile(
        new URL("../src/health-zh/" + translation + ".md", import.meta.url),
        "utf8",
      );
      const titles = text
        .split("\n")
        .filter((line) => /^##+ /.test(line))
        .map((line) => line.replace(/^##+ /, ""));
      for (const heading of headings)
        assert.ok(titles.includes(heading), heading);
    } else {
      assert.ok(chineseOriginals.has(url));
      assert.equal(new URL(url).hostname, "www.who.int");
    }
  }
});
