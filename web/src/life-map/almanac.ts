import type { Almanac } from "../../../shared/pmo.ts";
import { dayNumber, isoDate } from "./geometry.ts";
import { lunarDays, solarTerms } from "../../../shared/almanacNames.ts";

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

export function almanacDay(iso: string, calendar: Almanac) {
  const year = Number(iso.slice(0, 4));
  const festivals = fixed[iso.slice(5)] ? [fixed[iso.slice(5)]] : [];
  const table = calendar[year];
  // Annual editions include just January and February of the following year.
  const first = (Number(iso.slice(5, 7)) - 1) * 2;
  if (!table || first >= table.solar.length)
    return { lunar: "", short: "", term: "", festivals };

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
export function festivalMarkers(
  left: number,
  right: number,
  calendar: Almanac = {},
) {
  const marks: { day: number; name: string }[] = [];
  for (let day = Math.ceil(left); day <= right; day++) {
    const { festivals } = almanacDay(isoDate(day), calendar);
    if (festivals.length) marks.push({ day, name: festivals.join("、") });
  }
  return marks;
}
