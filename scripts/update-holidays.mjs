// Keep verified notices available offline. Never replace a year on a failed check.
import { writeFile } from "node:fs/promises";
import { holidaySchedule } from "../cloudflare/src/holidaySchedule.ts";
import archive from "../web/src/life-map/holidayData.json" with { type: "json" };

const years = {};
for (let year = 2021; year <= new Date().getUTCFullYear() + 1; year++) {
  const notice = await holidaySchedule(year);
  if (!notice) {
    if (archive[year] || year <= new Date().getUTCFullYear())
      throw new Error("缺少 " + year + " 年公告");
    break;
  }
  years[year] = notice;
  console.log(year, notice.source, notice.off.length, notice.work.length);
}
await writeFile(
  new URL("../web/src/life-map/holidayData.json", import.meta.url),
  JSON.stringify(years, null, 2) + "\n",
);
