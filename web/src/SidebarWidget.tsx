import { DateTime } from "luxon";
import type { Board } from "../../shared/contracts";
import { dateLabel } from "./api";
import SidebarWeek, { sidebarWeekDates, sidebarWeekdays } from "./SidebarWeek";

export const sidebarWidgetOptions = {
  week: "周历",
  reminder: "下一条提醒",
  activity: "本周完成节奏",
};

export type SidebarWidgetId = keyof typeof sidebarWidgetOptions;

export function isSidebarWidgetId(
  value: string | null,
): value is SidebarWidgetId {
  return value !== null && Object.hasOwn(sidebarWidgetOptions, value);
}

function SidebarReminder({
  date,
  reminder,
}: {
  date: string;
  reminder: NonNullable<Board["nextReminder"]>;
}) {
  const time = DateTime.fromISO(reminder.at, { zone: "Asia/Shanghai" });
  const reminderDate = time.toFormat("yyyy-MM-dd");

  return (
    <section className="sidebar-widget" aria-label="下一条提醒">
      <p className="sidebar-widget-label">
        下个提醒
        <span>{reminderDate === date ? "今天" : dateLabel(reminderDate)}</span>
      </p>
      <div className="sidebar-reminder">
        <time dateTime={reminder.at}>{time.toFormat("HH:mm")}</time>
        <strong title={reminder.title}>{reminder.title}</strong>
      </div>
    </section>
  );
}

function SidebarActivity({
  date,
  statistics,
}: {
  date: string;
  statistics: Board["statistics"];
}) {
  const recent = statistics.days.slice(-7);
  const week = sidebarWeekDates(date).map((day, index) => ({
    day,
    weekday: sidebarWeekdays[index],
    count: recent.find((entry) => entry.date === day)?.count ?? 0,
  }));
  const total = week.reduce((sum, { count }) => sum + count, 0);
  const max = Math.max(1, ...week.map(({ count }) => count));

  return (
    <section className="sidebar-widget" aria-label="本周完成节奏">
      <p className="sidebar-widget-label">
        本周完成<strong>{total} 项</strong>
      </p>
      <div
        className="sidebar-week-grid sidebar-activity"
        role="img"
        aria-label={week
          .filter(({ day }) => day <= date)
          .map(({ count, weekday }) => `周${weekday}完成 ${count} 项`)
          .join("，")}
      >
        {week.map(({ day, weekday, count }) => (
          <span
            key={day}
            className="sidebar-activity-day"
            aria-current={day === date ? "date" : undefined}
            title={
              day <= date
                ? `${dateLabel(day, true)} · 完成 ${count} 项`
                : undefined
            }
          >
            <span
              className={`sidebar-activity-bar${count ? " has-activity" : ""}`}
              style={
                count
                  ? { height: `${Math.max(3, (count / max) * 16)}px` }
                  : undefined
              }
            />
            {weekday}
          </span>
        ))}
      </div>
    </section>
  );
}

export default function SidebarWidget({
  kind,
  date,
  board,
}: {
  kind: SidebarWidgetId;
  date: string;
  board: Board | null;
}) {
  if (kind === "reminder" && board?.nextReminder) {
    return <SidebarReminder date={date} reminder={board.nextReminder} />;
  }
  if (kind === "activity" && board) {
    return <SidebarActivity date={date} statistics={board.statistics} />;
  }
  return <SidebarWeek date={date} />;
}
