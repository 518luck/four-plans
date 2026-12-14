import { useEffect, useState, type ReactNode } from "react";
import { Clock3, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SavingsSalary } from "../../shared/contracts";
import { AnimatedMoney } from "./SavingsNumbers";
import ClockNumber from "./ClockNumber";
import { dateLabel } from "./dateLabels";
import {
  paydayDate,
  salaryRates,
  secondsToday,
  type MonthSummary,
} from "./savings";

// 每小时的高度只控制进度线的形状，金额仍按完整秒数均摊。
const heights = [
  0, 5, 6, 7, 13, 15, 16, 18, 29, 35, 36, 38, 46, 48, 49, 52, 65, 71, 72, 73,
  78, 79, 92, 98, 100,
];
const points = heights.map((height, hour) => `${hour},${100 - height}`);

function LiveSalary({
  today,
  perSecond,
  children,
}: {
  today: string;
  perSecond: number;
  children: ReactNode;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    let timer: number;
    function sync() {
      clearInterval(timer);
      if (document.hidden) return;
      tick();
      timer = window.setInterval(tick, 1000);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const seconds = secondsToday(now, today);
  const hours = seconds / 3600;
  const hour = Math.min(23, Math.floor(hours));
  const height =
    heights[hour] + (heights[hour + 1] - heights[hour]) * (hours - hour);
  const current = `${hours},${100 - height}`;
  return (
    <>
      <div>
        <strong className="savings-earned" title="按自然日估算">
          <span>今日已赚</span>
          <AnimatedMoney cents={seconds * perSecond} precision={1} />
        </strong>
        {children}
      </div>
      <div className="salary-chart">
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 24 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline
            points={[current, ...points.slice(hour + 1)].join(" ")}
            vectorEffect="non-scaling-stroke"
            stroke="var(--muted)"
            strokeOpacity=".4"
            strokeDasharray="3 6"
            strokeWidth="2"
          />
          <polyline
            points={[...points.slice(0, hour + 1), current].join(" ")}
            vectorEffect="non-scaling-stroke"
            stroke="currentColor"
            strokeWidth="4"
          />
        </svg>
        <div
          className="salary-point"
          style={{ left: (hours / 24) * 100 + "%", bottom: height + "%" }}
        >
          <div className="salary-time" data-end={hours >= 8}>
            <ClockNumber value={Math.floor(hours)} hours />:
            <ClockNumber value={Math.floor(seconds / 60) % 60} />:
            <ClockNumber value={seconds % 60} />
          </div>
        </div>
      </div>
    </>
  );
}

export default function SalaryClock({
  monthPicker,
  summary,
  salary,
  today,
  onSetup,
  onRecord,
}: {
  monthPicker: ReactNode;
  summary: MonthSummary;
  salary: SavingsSalary | null;
  today: string;
  onSetup: () => void;
  onRecord: (date: string) => void;
}) {
  const { days, salaryCents, paid, paydays, current } = summary;
  const rates = salaryRates(salaryCents, days);
  const expected =
    salary && current ? paydayDate(today.slice(0, 7), salary.payday) : "";
  const payday = salaryCents > 0 && (
    <div className="savings-payday">
      {current && (
        <span>
          {paid ? "实发" : "月薪"} <AnimatedMoney cents={salaryCents} />
        </span>
      )}
      <span>
        {paid
          ? paydays.map((date) => dateLabel(date)).join("、") + " 到账"
          : `预计 ${dateLabel(expected)}发薪`}
      </span>
      {!paid && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onRecord(expected > today ? today : expected)}
        >
          记工资
        </Button>
      )}
    </div>
  );
  return (
    <section className="savings-clock">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="savings-section-title">
          <Clock3 aria-hidden="true" />
          工资时钟
        </h2>
        {monthPicker}
        {(current || !paid) && (
          <Button
            size="sm"
            variant="outline"
            onClick={current ? onSetup : () => onRecord("")}
          >
            {current && <Settings2 data-icon="inline-start" />}
            {!current ? "补记工资" : salary ? "工资设置" : "设置月薪"}
          </Button>
        )}
      </header>

      {salaryCents > 0 ? (
        <div className="salary-body">
          {current ? (
            <LiveSalary today={today} perSecond={rates.second}>
              {payday}
            </LiveSalary>
          ) : (
            <div>
              <strong className="savings-earned">
                <span>当月实发工资</span>
                <AnimatedMoney cents={paid} />
              </strong>
              {payday}
            </div>
          )}
          <dl className="savings-rates">
            <div>
              <dt>每天</dt>
              <dd>
                <AnimatedMoney cents={rates.daily} />
              </dd>
            </div>
            <div>
              <dt>每小时</dt>
              <dd>
                <AnimatedMoney cents={rates.hourly} />
              </dd>
            </div>
            <div>
              <dt>每分钟</dt>
              <dd>
                <AnimatedMoney cents={rates.minute} precision={4} />
              </dd>
            </div>
            <div>
              <dt>每秒</dt>
              <dd>
                <AnimatedMoney cents={rates.second} precision={6} />
              </dd>
            </div>
          </dl>
        </div>
      ) : (
        <p className="text-sm text-secondary-foreground">
          {current
            ? "设置月薪和发薪日，查看每秒收入。"
            : "补记实发工资，查看这个月的收入拆解。"}
        </p>
      )}
    </section>
  );
}
