import { useEffect, useState } from "react";
import type { HolidaySchedule } from "../../../shared/contracts";
import { beijingDate } from "../../../shared/planDates.mts";
import { ApiError, request } from "../api";
import archive from "./holidayData.json";

const verified: Record<number, HolidaySchedule> = archive;
type Result = HolidaySchedule | null | "error";

export function useHolidaySchedule(day: string, onUnauthorized: () => void) {
  const [results, setResults] = useState<Record<number, Result>>({});
  const year = Number(day.slice(0, 4));
  const month = day.slice(5, 7);
  const first = month === "01" ? year - 1 : year;
  const last = month === "12" ? year + 1 : year;
  const current = Number(beijingDate().slice(0, 4));
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    for (let y = first; y <= last; y++) {
      if (y < 2008 || y > current + 1 || (y < current && verified[y])) continue;
      void request<HolidaySchedule | null>("/api/life-map/holidays?year=" + y, {
        signal,
      })
        .then((data) => {
          if (!signal.aborted) setResults((prev) => ({ ...prev, [y]: data }));
        })
        .catch((error) => {
          if (signal.aborted) return;
          if (error instanceof ApiError && error.status === 401)
            onUnauthorized();
          else setResults((prev) => ({ ...prev, [y]: "error" }));
        });
    }
    return () => controller.abort();
  }, [first, last, current, onUnauthorized]);

  function schedule(y: number) {
    const result = results[y];
    return result && result !== "error" ? result : verified[y];
  }
  function arrangement(iso: string) {
    const y = Number(iso.slice(0, 4));
    // A January holiday can start in the preceding December.
    for (const noticeYear of [y, y + 1]) {
      const data = schedule(noticeYear);
      if (data?.off.includes(iso)) return { label: "放假", noticeYear };
      if (data?.work.includes(iso)) return { label: "补班", noticeYear };
    }
  }
  const noticeYear = arrangement(day)?.noticeYear ?? year;
  const source = schedule(noticeYear)?.source;
  const result = results[noticeYear];
  let status = "";
  if (source && (result === "error" || result === null))
    status = "同步失败，显示已核实的存档";
  if (!source) {
    if (result === "error") status = "暂时无法核实放假调休安排";
    else if (year < 2008 || year > current + 1 || result === null)
      status = "暂无已核实的放假调休安排";
    else status = "正在核对放假调休安排…";
  }
  return { arrangement, source, status };
}
