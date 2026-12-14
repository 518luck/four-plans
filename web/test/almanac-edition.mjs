import { almanac } from "../../cloudflare/src/almanacData.ts";
import { almanacDay } from "../src/life-map/almanac.ts";

// Recreate the text layer of an annual edition from the verified day labels.
export function edition(year, labelYear = year) {
  const title = String(labelYear).replace(
    /\d/g,
    (n) => "○一二三四五六七八九"[n],
  );
  let text = title + "年 日历资料\n中国科学院紫金山天文台编制";
  for (let m = 0; m < 14; m++) {
    text += "星期六";
    let terms = "";
    const count = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= count; d++) {
      const iso = new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
      const { short, term } = almanacDay(iso, almanac);
      text += d + short.replace("腊月", "十二月");
      if (term) terms += "【" + term + "】" + d + "日12时00分";
    }
    text += terms;
  }
  return text;
}
