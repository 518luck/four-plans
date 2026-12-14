import { lunarDays, solarTerms } from "./almanacNames.ts";
import type { almanac } from "./almanacData.ts";

export type Almanac = typeof almanac;
type Year = Almanac[number];
type Day = { name?: string; date: string; weekday?: string };
type Term = { term: string; m: number; d: number };
const names =
  "正月 二月 三月 四月 五月 六月 七月 八月 九月 十月 十一月 腊月".split(" ");

function check(ok: unknown, year: number): asserts ok {
  if (!ok) throw new Error(year + " 年历书数据不符");
}

// Both the historical volume and the annual PDFs must form one continuous calendar.
export function compileYear(
  year: number,
  days: Day[],
  solar: Term[],
  previous?: Year,
  monthCount = 12,
): Year {
  const start = Date.UTC(year, 0, 1);
  check(
    days.length === (Date.UTC(year, monthCount, 1) - start) / 86400000,
    year,
  );
  check(solar.length === monthCount * 2, year);
  const months: Year["months"] = [];
  const last = previous?.months.at(-1);
  let month = last?.[1];
  let day = last ? (start - Date.UTC(year - 1, 0, 1)) / 86400000 - last[0] : 0;
  for (const [i, entry] of days.entries()) {
    const name = entry.name?.replace("十二月", "腊月");
    const n = lunarDays.indexOf(entry.date) + 1;
    if (entry.weekday)
      check(
        entry.weekday ===
          "日一二三四五六"[new Date(start + i * 86400000).getUTCDay()],
        year,
      );
    if (n === 1) {
      check((day === 29 || day === 30) && name && month, year);
      const next = (names.indexOf(month.replace("闰", "")) + 1) % 12;
      check(
        name === names[next] ||
          (!month.startsWith("闰") && name === "闰" + month),
        year,
      );
    } else {
      check(n > 0 && (!day || n === day + 1), year);
      if (name && month) check(name === month, year);
    }
    day = n;
    if (name) month = name;
    check(month, year);
    if (i === 0 || day === 1) months.push([i + 1 - day, month]);
  }
  const values = solar.map(({ term, m, d }, i) => {
    check(term === solarTerms[i] && m === Math.floor(i / 2) + 1, year);
    check(d >= 1 && d <= new Date(Date.UTC(year, m, 0)).getUTCDate(), year);
    if (i % 2) check(d > solar[i - 1].d, year);
    return d;
  });
  return { months, solar: values };
}

export function appendEdition(
  known: Almanac,
  year: number,
  raw: string,
): Almanac {
  const text = raw.normalize("NFKC").replace(/\s/g, "");
  const title = String(year).replace(
    /\d/g,
    (n) => "○一二三四五六七八九"[Number(n)],
  );
  check(text.startsWith(title + "年日历资料中国科学院紫金山天文台编制"), year);
  const blocks = [
    ...text.matchAll(
      /星期六(.*?)【(.{2})】(\d+)日\d+时\d+分【(.{2})】(\d+)日/g,
    ),
  ];
  check(blocks.length === 14 && known[year - 1] && !known[year + 1], year);

  const updated = { ...known };
  for (const start of [0, 12]) {
    const days: Day[] = [],
      solar: Term[] = [];
    const months = blocks.slice(start, start + 12);
    for (const [i, [, cells, first, a, second, b]] of months.entries()) {
      let count = 0;
      for (const [, n, label] of cells.matchAll(/(\d+)([^\d]+)/g)) {
        check(Number(n) === ++count, year);
        days.push(
          label.endsWith("月")
            ? { name: label, date: "初一" }
            : { date: label },
        );
      }
      check(
        count === new Date(Date.UTC(year, start + i + 1, 0)).getUTCDate(),
        year,
      );
      solar.push(
        { term: first, m: i + 1, d: Number(a) },
        { term: second, m: i + 1, d: Number(b) },
      );
    }
    const y = year + start / 12;
    updated[y] = compileYear(y, days, solar, updated[y - 1], months.length);
  }

  // The prior edition already covered January and February. Compare every
  // lunar month boundary and solar term before replacing those two months.
  const prior = known[year];
  if (prior) {
    const march = (Date.UTC(year, 2, 1) - Date.UTC(year, 0, 1)) / 86400000;
    const overlap = updated[year].months.filter(([offset]) => offset < march);
    check(
      JSON.stringify(overlap) === JSON.stringify(prior.months) &&
        updated[year].solar.slice(0, 4).join() === prior.solar.join(),
      year,
    );
  }
  return updated;
}
