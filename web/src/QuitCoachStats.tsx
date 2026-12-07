import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { ReactNode } from "react";
import { ChartNoAxesColumn, ChevronDown } from "lucide-react";
import type { QuitCoachState, QuitCoachWindowStats } from "./api";
import "./quit-coach-stats.css";

const percent = new Intl.NumberFormat("zh-CN", {
  style: "percent",
  maximumFractionDigits: 0,
});

function Metric({
  title,
  label,
  rate,
  children,
}: {
  title: string;
  label: string;
  rate: number | null;
  children: ReactNode;
}) {
  return (
    <div className="coach-stat-metric">
      <dt>{title}</dt>
      <dd>
        <div className="coach-stat-reading">
          <strong>{rate === null ? "—" : percent.format(rate)}</strong>
          <span>{label}</span>
        </div>
        {rate !== null && (
          <Progress value={rate * 100} aria-label={`${title}${label}`} />
        )}
        {children}
      </dd>
    </div>
  );
}

function SmokingWindow({
  hours,
  stats,
}: {
  hours: number;
  stats: QuitCoachWindowStats;
}) {
  return (
    <Metric
      title={`救急后 ${hours} 小时内`}
      rate={stats.coverageRate}
      label="确认率"
    >
      {stats.coverageRate === null ? (
        <p>还没有满 {hours} 小时的记录。</p>
      ) : (
        <>
          <p>
            已确认 {stats.confirmedCount}/{stats.maturedCount} 次，待确认{" "}
            {stats.unknownCount} 次
          </p>
          {stats.smokeFreeRate !== null && (
            <p>
              已确认的记录中，{stats.smokeFreeCount} 次没抽烟（
              {percent.format(stats.smokeFreeRate)}），{stats.smokedCount}{" "}
              次抽了烟。
            </p>
          )}
        </>
      )}
    </Metric>
  );
}

export default function QuitCoachStats({ state }: { state: QuitCoachState }) {
  const { answeredCount, dueCount, easedCount, coverageRate } =
    state.followupStats;
  return (
    <Collapsible className="coach-stats">
      <CollapsibleTrigger render={<Button variant="ghost" />}>
        <span className="coach-extra-icon">
          <ChartNoAxesColumn size={16} aria-hidden="true" />
        </span>
        <span>回访统计</span>
        {dueCount > 0 && (
          <small>
            已回访 {answeredCount}/{dueCount} 次
          </small>
        )}
        <ChevronDown size={15} aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <dl className="coach-stat-metrics">
          <Metric title="15 分钟回访" label="回访率" rate={coverageRate}>
            {coverageRate === null ? (
              <p>还没有到回访时间的记录。</p>
            ) : (
              <>
                <p>
                  已回访 {answeredCount}/{dueCount} 次，待回访{" "}
                  {dueCount - answeredCount} 次
                </p>
                {answeredCount > 0 && (
                  <p>已回访的记录中，{easedCount} 次烟瘾有所缓解。</p>
                )}
              </>
            )}
          </Metric>
          <SmokingWindow hours={1} stats={state.outcome1h} />
          <SmokingWindow hours={24} stats={state.outcome24h} />
        </dl>
      </CollapsibleContent>
    </Collapsible>
  );
}
