import { addDays } from "../../shared/planDates.mts";
import { dateLabel } from "./dateLabels";

export const sidebarWeekdays = ["一", "二", "三", "四", "五", "六", "日"];

export function sidebarWeekDates(date: string) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const monday = addDays(date, -((weekday + 6) % 7));
  return sidebarWeekdays.map((_, index) => addDays(monday, index));
}

export default function SidebarWeek({ date }: { date: string }) {
  const month = date.slice(0, 7);

  return (
    <section className="sidebar-widget sidebar-week" aria-label="本周日期">
      <time className="sidebar-week-month" dateTime={month}>
        {Number(month.slice(5))} 月
      </time>
      <div className="sidebar-week-grid">
        {sidebarWeekdays.map((label) => (
          <span className="sidebar-week-weekday" key={label} aria-hidden="true">
            {label}
          </span>
        ))}
        {sidebarWeekDates(date).map((day) => (
          <time
            key={day}
            className={`sidebar-week-date${day.startsWith(month) ? "" : " is-outside-month"}`}
            dateTime={day}
            aria-label={dateLabel(day, true)}
            aria-current={day === date ? "date" : undefined}
          >
            {Number(day.slice(8))}
          </time>
        ))}
      </div>
    </section>
  );
}
