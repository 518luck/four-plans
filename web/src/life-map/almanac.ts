import { almanac } from "./almanacData.ts";
import { dayNumber, isoDate } from "./geometry.ts";

const solarTerms =
  "小寒 大寒 立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至".split(
    " ",
  );
const lunarDays =
  "初一 初二 初三 初四 初五 初六 初七 初八 初九 初十 十一 十二 十三 十四 十五 十六 十七 十八 十九 二十 廿一 廿二 廿三 廿四 廿五 廿六 廿七 廿八 廿九 三十".split(
    " ",
  );
const fixed: Record<string, string> = {
  "01-01": "元旦",
  "05-01": "劳动节",
  "10-01": "国庆节",
};
const traditional: Record<string, string> = {
  正月初一: "春节",
  正月十五: "元宵节",
  五月初五: "端午节",
  七月初七: "七夕",
  八月十五: "中秋节",
  九月初九: "重阳节",
  腊月初八: "腊八节",
};

export function almanacDay(iso: string) {
  const year = Number(iso.slice(0, 4));
  const festivals = fixed[iso.slice(5)] ? [fixed[iso.slice(5)]] : [];
  const table = almanac[year];
  if (!table) return { lunar: "", short: "", term: "", festivals };

  const offset = dayNumber(iso) - dayNumber(year + "-01-01");
  let index = table.months.length - 1;
  while (index > 0 && table.months[index][0] > offset) index--;
  const [start, month] = table.months[index];
  const lunar = month + lunarDays[offset - start];
  // A leap month has its own name. New Year's Eve may be the 29th or 30th.
  const next = table.months[index + 1];
  const eve = next?.[1] === "正月" && next[0] === offset + 1;
  const name = eve ? "除夕" : traditional[lunar];
  if (name) festivals.push(name);
  const first = (Number(iso.slice(5, 7)) - 1) * 2;
  const day = Number(iso.slice(8));
  const term =
    table.solar[first] === day
      ? solarTerms[first]
      : table.solar[first + 1] === day
        ? solarTerms[first + 1]
        : "";
  if (term === "清明") festivals.push("清明节");
  return {
    lunar,
    short: offset === start ? month : lunarDays[offset - start],
    term,
    festivals,
  };
}

export function calendarLabels(
  info: ReturnType<typeof almanacDay>,
  personal: string[],
) {
  const term = info.term && info.term !== "清明" ? [info.term] : [];
  return [...new Set([...info.festivals, ...personal, ...term])];
}

// Only mark festivals on the scroll. Solar terms remain available on hover.
export function festivalMarkers(left: number, right: number) {
  const marks: { day: number; name: string }[] = [];
  for (let day = Math.ceil(left); day <= right; day++) {
    const { festivals } = almanacDay(isoDate(day));
    if (festivals.length) marks.push({ day, name: festivals.join("、") });
  }
  return marks;
}
