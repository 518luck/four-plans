import { lunarDays } from "../../../shared/almanacNames.ts";
import { skyClock } from "../skyClock.ts";

export const daylight = ["sunrise", "noon", "sunset"] as const;
export type Daylight = (typeof daylight)[number];
export type Period = Daylight | "night";

export function diaryDaylight(now: number): Daylight {
  const { night, progress } = skyClock(now);
  if (night) return "noon"; // 浅色主题在夜间也展示完整日面。
  // 晨、暮各占当日白昼的五分之一，随季节一起伸缩。
  if (progress < 0.2) return "sunrise";
  return progress < 0.8 ? "noon" : "sunset";
}

const calendar = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
  timeZone: "Asia/Shanghai",
  month: "long",
  day: "numeric",
});
const phases = [
  "新月",
  "蛾眉月",
  "上弦月",
  "盈凸月",
  "满月",
  "亏凸月",
  "下弦月",
  "残月",
];

function lunarDate(time: number) {
  const parts = calendar.formatToParts(time);
  // 配合中文月份时，WebKit 会把农历日输出为“廿一”，Chrome 输出“21”。
  const day = parts.find((part) => part.type === "day")!.value;
  return {
    day: Number(day) || lunarDays.indexOf(day) + 1,
    month: parts.find((part) => part.type === "month")!.value,
  };
}

export function diaryMoon(date: string) {
  const time = Date.parse(date);
  const { day, month } = lunarDate(time);
  // 按农历初一、初八、十五、廿三绘制新月、上弦、满月、下弦。
  // 下弦之后检查本月是否有三十，让大小月都恰好在下一个初一合拢。
  let fraction;
  if (day <= 15) fraction = (day - 1) / 28;
  else if (day <= 23) fraction = 0.5 + (day - 15) / 32;
  else {
    const last = lunarDate(time + (30 - day) * 86_400_000).day === 1 ? 29 : 30;
    fraction = 0.75 + (day - 23) / (4 * (last - 22));
  }
  const slot =
    day === 1 ? 0 : Math.min(7, Math.max(1, Math.round(fraction * 8)));
  return {
    fraction,
    slot,
    label: `农历${month}${lunarDays[day - 1]} · ${phases[slot]}`,
  };
}
