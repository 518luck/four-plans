// Rebuild from the Purple Mountain Observatory's published calendars only.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { lunarDays, solarTerms } from "../web/src/life-map/almanacNames.ts";

const web = createRequire(new URL("../web/package.json", import.meta.url));
const { getDocument } = await import(
  web.resolve("pdfjs-dist/legacy/build/pdf.mjs")
);
const index =
  "https://pmo.cas.cn/xwdt2019/kpdt2019/202203/t20220309_6386774.html";
const archive = "P020261214739793493358.pdf";

async function download(file) {
  const response = await fetch(new URL(file, index), {
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(file + " HTTP " + response.status);
  return response;
}

async function pages(file) {
  const data = await (await download(file)).arrayBuffer();
  const task = getDocument({ data });
  try {
    const doc = await task.promise;
    const result = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      result.push(
        items
          .map((item) => item.str + (item.hasEOL ? "\n" : ""))
          .join("")
          .normalize("NFKC"),
      );
    }
    assert.match(result[0].replace(/\s/g, ""), /中国科学院紫金山天文台编制/);
    return result;
  } finally {
    await task.destroy();
  }
}

const rows = [];
let month, day;
function recordYear(year, days, solar, monthCount = 12) {
  const start = Date.UTC(year, 0, 1);
  assert.equal(
    days.length,
    (Date.UTC(year, monthCount, 1) - start) / 86400000,
    String(year),
  );
  assert.equal(solar.length, monthCount * 2, String(year));
  const months = [];
  for (const [i, { name, date, weekday }] of days.entries()) {
    const current = new Date(start + i * 86400000);
    const iso = current.toISOString().slice(0, 10);
    if (weekday)
      assert.equal(weekday, "日一二三四五六"[current.getUTCDay()], iso);
    const n = lunarDays.indexOf(date) + 1;
    assert.ok(n > 0, iso);
    if (n === 1) {
      assert.ok(day === 29 || day === 30, iso);
      assert.ok(name, iso);
    } else if (day) {
      assert.equal(n, day + 1, iso);
      if (name) assert.equal(name, month, iso);
    }
    day = n;
    if (name) month = name;
    assert.ok(month, iso);
    if (i === 0 || day === 1)
      months.push([i + 1 - day, month.replace("十二月", "腊月")]);
  }
  const values = solar.map(({ term, m, d }, i) => {
    assert.equal(term, solarTerms[i], String(year));
    assert.equal(m, Math.floor(i / 2) + 1, String(year));
    assert.ok(d >= 1 && d <= new Date(Date.UTC(year, m, 0)).getUTCDate());
    return d;
  });
  rows.push(
    "  " + year + ": " + JSON.stringify({ months, solar: values }) + ",",
  );
}

// The historical volume has four Gregorian months per page, one column per
// month. Use the main solar-term table, not dates in historical footnotes.
const history = await pages(archive);
assert.equal(history.length, 2 + 3 * (2026 - 1821 + 1));
for (let year = 1821; year <= 2026; year++) {
  const offset = 2 + 3 * (year - 1821);
  const days = [],
    solar = [];
  for (const text of history.slice(offset, offset + 3)) {
    assert.ok(text.startsWith("公元" + year + "年"));
    for (const line of text.split("\n")) {
      const entry =
        /^(.*月)?(..)[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]([日一二三四五六])$/.exec(
          line.replace(/\s/g, ""),
        );
      if (entry)
        days.push({ name: entry[1], date: entry[2], weekday: entry[3] });
      const term = /^(..)(?:\d\))? (\d+) (\d+) \d+ \d+$/.exec(line);
      if (term)
        solar.push({ term: term[1], m: Number(term[2]), d: Number(term[3]) });
    }
  }
  recordYear(year, days, solar);
}

// The annual edition shows the month name on day one. Its last calendar
// page also includes January and February of the following year.
const annual = new Map();
const html = await (await download(index)).text();
for (const [, file, label] of html.matchAll(
  /<a\b[^>]*href="\.\/(P\d+\.pdf)"[^>]*>(.*?)<\/a>/gs,
)) {
  const year = Number(label.match(/《(\d{4})年日历资料》/)?.[1]);
  if (year >= 2027) annual.set(year, file);
}
assert.ok(annual.has(2027), "未找到 2027 年日历资料");
const last = Math.max(...annual.keys());
for (let year = 2027; year <= last; year++) {
  assert.ok(annual.has(year), "缺少 " + year + " 年日历资料");
  const text = (await pages(annual.get(year))).join("").replace(/\s/g, "");
  const yearLabel = String(year).replace(
    /\d/g,
    (digit) => "○一二三四五六七八九"[Number(digit)],
  );
  assert.ok(text.startsWith(yearLabel + "年日历资料"), String(year));
  const blocks = [
    ...text.matchAll(
      /星期六(.*?)【(.{2})】(\d+)日\d+时\d+分【(.{2})】(\d+)日/g,
    ),
  ];
  assert.equal(blocks.length, 14, String(year));
  for (const start of year === last ? [0, 12] : [0]) {
    const days = [],
      solar = [];
    const months = blocks.slice(start, start + 12);
    for (const [i, [, cells, first, a, second, b]] of months.entries()) {
      let count = 0;
      for (const [, n, label] of cells.matchAll(/(\d+)([^\d]+)/g)) {
        assert.equal(Number(n), ++count);
        days.push(
          label.endsWith("月")
            ? { name: label, date: "初一" }
            : { date: label },
        );
      }
      assert.equal(
        count,
        new Date(Date.UTC(year, start + i + 1, 0)).getUTCDate(),
      );
      solar.push(
        { term: first, m: i + 1, d: Number(a) },
        { term: second, m: i + 1, d: Number(b) },
      );
    }
    recordYear(year + start / 12, days, solar, months.length);
  }
}

await writeFile(
  new URL("../web/src/life-map/almanacData.ts", import.meta.url),
  [
    "// Generated by scripts/update-almanac.mjs from 中国科学院紫金山天文台.",
    "// " + [archive, ...annual.values()].join(", "),
    'export const almanacSource =\n  "' + index + '";',
    'export const almanacRange = "1821 年 1 月至 ' + (last + 1) + ' 年 2 月";',
    "// Month starts are offsets from January 1. Solar terms give two days per published month.",
    "// prettier-ignore",
    "export const almanac: Record<number, { months: [number, string][]; solar: number[] }> = {",
    ...rows,
    "};",
    "",
  ].join("\n"),
);
