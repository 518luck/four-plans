import { ChartNoAxesColumn, ChevronDown } from "lucide-react";
import type { QuitCoachState, QuitCoachWindowStats } from "./api";
import "./quit-coach-stats.css";

const percent = new Intl.NumberFormat("zh-CN", {
  style: "percent",
  maximumFractionDigits: 0,
});

function SmokingWindow({
  hours,
  stats,
}: {
  hours: number;
  stats: QuitCoachWindowStats;
}) {
  return (
    <div>
      <dt>救急后 {hours} 小时内</dt>
      <dd>
        {stats.coverageRate === null ? (
          <>还没有满 {hours} 小时的救急记录。</>
        ) : (
          <>
            已确认 {stats.confirmedCount}/{stats.maturedCount} 次（
            {percent.format(stats.coverageRate)}），
            {stats.unknownCount} 次待确认。
            {stats.smokeFreeRate !== null && (
              <p>
                已确认的记录里，{stats.smokeFreeCount} 次没抽烟（
                {percent.format(stats.smokeFreeRate)}），
                {stats.smokedCount} 次抽了烟。
              </p>
            )}
          </>
        )}
      </dd>
    </div>
  );
}

export default function QuitCoachStats({ state }: { state: QuitCoachState }) {
  const { answeredCount, dueCount, easedCount, coverageRate } =
    state.followupStats;
  return (
    <details className="coach-stats">
      <summary>
        <ChartNoAxesColumn size={16} aria-hidden="true" />
        <span>回访统计</span>
        {dueCount > 0 && (
          <small>
            已回访 {answeredCount}/{dueCount} 次
          </small>
        )}
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <dl>
        <div>
          <dt>15 分钟回访</dt>
          <dd>
            {coverageRate === null ? (
              "还没有到回访时间的记录。"
            ) : (
              <>
                到期 {dueCount} 次，已回访 {answeredCount} 次（
                {percent.format(coverageRate)}）。
                {answeredCount > 0 && <>其中 {easedCount} 次烟瘾有所缓解。</>}
              </>
            )}
          </dd>
        </div>
        <SmokingWindow hours={1} stats={state.outcome1h} />
        <SmokingWindow hours={24} stats={state.outcome24h} />
      </dl>
    </details>
  );
}
