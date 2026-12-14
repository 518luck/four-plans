import type { HolidaySchedule } from "../../shared/contracts";

// holiday-cn locates the annual notice. Only publish dates that also appear
// in the State Council text, including workdays and cross-year breaks.
type Listing = {
  year: number;
  papers: string[];
  days: { date: string; isOffDay: boolean }[];
};

function noticeDate(text: string, year: number, month?: number) {
  const match = /^(?:(\d{4})年)?(?:(\d{1,2})月)?(\d{1,2})日$/.exec(text);
  if (!match) throw new Error("无法识别公告日期");
  const y = Number(match[1] ?? year),
    m = Number(match[2] ?? month),
    d = Number(match[3]);
  const iso = new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  if (
    iso !==
    [y, String(m).padStart(2, "0"), String(d).padStart(2, "0")].join("-")
  )
    throw new Error("公告日期无效");
  return iso;
}

function readNotice(year: number, html: string) {
  const text = html.replace(/<[^>]*>|\s|&nbsp;|（[^）]*）/g, "");
  if (!text.includes("国务院办公厅关于" + year + "年部分节假日安排的通知"))
    throw new Error("公告年份不符");

  const names = new Set([
    "元旦",
    "春节",
    "清明节",
    "劳动节",
    "端午节",
    "中秋节",
    "国庆节",
  ]);
  const off: string[] = [],
    work: string[] = [];
  const sections = text.split(/[一二三四五六七]、([^：。]{2,10})：/);
  for (let i = 1; i < sections.length; i += 2) {
    for (const name of sections[i].split("、")) {
      if (!names.delete(name)) throw new Error("公告节日不符");
    }
    const [breakText, next] = sections[i + 1].split("。");
    const [from, to] = breakText.split("放假")[0].split("至");
    const first = noticeDate(from, year);
    const last = to ? noticeDate(to, year, Number(first.slice(5, 7))) : first;
    const count = (Date.parse(last) - Date.parse(first)) / 86400000 + 1;
    const stated = breakText.match(/(\d+)天/);
    if (
      !breakText.includes("放假") ||
      count < 1 ||
      count > 31 ||
      (stated && count !== Number(stated[1]))
    )
      throw new Error("公告放假天数不符");
    for (let n = 0; n < count; n++)
      off.push(
        new Date(Date.parse(first) + n * 86400000).toISOString().slice(0, 10),
      );
    if (next?.endsWith("上班"))
      for (const date of next.slice(0, -2).split("、"))
        work.push(noticeDate(date, year));
  }
  if (
    names.size ||
    new Set([...off, ...work]).size !== off.length + work.length
  )
    throw new Error("公告不完整或日期重复");
  return { off, work };
}

export async function holidaySchedule(
  year: number,
): Promise<HolidaySchedule | null> {
  const options = {
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  } as const;
  const response = await fetch(
    "https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/" +
      year +
      ".json",
    options,
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("无法读取年度节假日");
  const { year: listedYear, papers, days } = (await response.json()) as Listing;
  const source = papers[0]?.replace(/^http:/, "https:");
  if (
    listedYear !== year ||
    papers.length !== 1 ||
    !/^https:\/\/www\.gov\.cn\/zhengce\/(?:zhengceku|content)\/[\d/-]+\/content_\d+\.htm$/.test(
      source,
    )
  )
    throw new Error("公告来源未核实");
  const notice = await fetch(source, options);
  if (!notice.ok) throw new Error("无法读取公告");
  const { off, work } = readNotice(year, await notice.text());
  const expected = new Map<string, boolean>();
  for (const d of off) expected.set(d, true);
  for (const d of work) expected.set(d, false);
  for (const { date, isOffDay } of days) {
    if (expected.get(date) !== isOffDay || !expected.delete(date))
      throw new Error("节假日与公告不符");
  }
  if (expected.size) throw new Error("节假日数据缺失");
  return { source, off, work };
}
