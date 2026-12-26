import {
  readUpstreamJson,
  upstreamDetails,
  upstreamError,
} from "./upstream.ts";
import type { HolidaySchedule } from "../../shared/contracts";
import { HttpError } from "./domain.ts";

// holiday-cn locates the annual notice. Only publish dates that also appear
// in the State Council text, including workdays and cross-year breaks.
type Listing = {
  year: number;
  papers: string[];
  days: { date: string; isOffDay: boolean }[];
};

const unavailable = "暂时无法核实放假调休安排";

function unverified(
  reason: string,
  details?: ErrorOptions & ReturnType<typeof upstreamDetails>,
) {
  return new HttpError(502, unavailable, "unverified", { reason, ...details });
}

function noticeDate(text: string, year: number, month?: number) {
  const match = /^(?:(\d{4})年)?(?:(\d{1,2})月)?(\d{1,2})日$/.exec(text);
  if (!match) throw unverified("unrecognized_notice_date");
  const y = Number(match[1] ?? year),
    m = Number(match[2] ?? month),
    d = Number(match[3]);
  const iso = new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  if (
    iso !==
    [y, String(m).padStart(2, "0"), String(d).padStart(2, "0")].join("-")
  )
    throw unverified("invalid_notice_date");
  return iso;
}

function readNotice(year: number, html: string) {
  const text = html.replace(/<[^>]*>|\s|&nbsp;|（[^）]*）/g, "");
  if (!text.includes("国务院办公厅关于" + year + "年部分节假日安排的通知"))
    throw unverified("notice_year_mismatch");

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
      if (!names.delete(name)) throw unverified("unexpected_holiday");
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
      throw unverified("duration_mismatch");
    for (let n = 0; n < count; n++)
      off.push(
        new Date(Date.parse(first) + n * 86400000).toISOString().slice(0, 10),
      );
    if (next?.endsWith("上班"))
      for (const date of next.slice(0, -2).split("、"))
        work.push(noticeDate(date, year));
  }
  if (names.size) throw unverified("incomplete_notice");
  if (new Set([...off, ...work]).size !== off.length + work.length)
    throw unverified("duplicate_notice_date");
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
  if (!response.ok)
    throw unverified("listing_http_error", await upstreamError(response));
  const { data: listing, raw } = await readUpstreamJson<Listing>(
    response,
    502,
    unavailable,
    "unverified",
  );
  if (listing?.year !== year)
    throw unverified(
      "listing_year_mismatch",
      upstreamDetails(response, listing?.year ? undefined : raw),
    );
  const { papers, days } = listing;
  const source = papers[0]?.replace(/^http:/, "https:");
  if (
    papers.length !== 1 ||
    !/^https:\/\/www\.gov\.cn\/zhengce\/(?:zhengceku|content)\/[\d/-]+\/content_\d+\.htm$/.test(
      source,
    )
  )
    throw unverified("unverified_source", upstreamDetails(response));
  const notice = await fetch(source, options);
  if (!notice.ok)
    throw unverified("notice_http_error", await upstreamError(notice));
  const { off, work } = readNotice(year, await notice.text());
  const expected = new Map<string, boolean>();
  for (const d of off) expected.set(d, true);
  for (const d of work) expected.set(d, false);
  for (const { date, isOffDay } of days) {
    if (expected.get(date) !== isOffDay || !expected.delete(date))
      throw unverified("schedule_mismatch");
  }
  if (expected.size) throw unverified("missing_dates");
  return { source, off, work };
}
