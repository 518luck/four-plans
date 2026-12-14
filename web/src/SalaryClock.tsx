import { useEffect, useState, type ReactNode } from "react";
import { Clock3, CalendarDays, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SavingsSalary } from "../../shared/contracts";
import { dateLabel } from "./dateLabels";
import {
  money,
  paydayDate,
  salaryRates,
  secondsToday,
  type MonthSummary,
} from "./savings";

function LiveSalary({
  today,
  perSecond,
}: {
  today: string;
  perSecond: number;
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
  const [amount, fraction] = money(seconds * perSecond, 4).split(".");
  return (
    <>
      <svg
        viewBox="0 0 160 160"
        className="savings-dial"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
      >
        <circle cx="80" cy="80" r="78" strokeOpacity=".18" strokeWidth="3" />
        <circle
          cx="80"
          cy="80"
          r="74"
          fill="var(--surface)"
          strokeOpacity=".45"
        />
        {Array.from({ length: 60 }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${i * 6} 80 80)`}
            d={i % 5 ? "M80 12v3" : "M80 12v8"}
            strokeWidth={i % 5 ? 1 : 2.5}
            opacity={i % 5 ? 0.4 : 1}
          />
        ))}
        <g
          stroke="none"
          fill="var(--secondary)"
          textAnchor="middle"
          fontSize="12"
          fontWeight="600"
        >
          <text x="80" y="36">
            12
          </text>
          <text x="128" y="84">
            3
          </text>
          <text x="80" y="132">
            6
          </text>
          <text x="32" y="84">
            9
          </text>
        </g>
        <path
          d="M80 80V48"
          strokeWidth="6"
          transform={`rotate(${seconds / 120} 80 80)`}
        />
        <path
          d="M80 80V29"
          strokeWidth="4"
          transform={`rotate(${seconds / 10} 80 80)`}
        />
        <path
          d="M80 94V18"
          stroke="var(--savings-warm)"
          strokeWidth="1.8"
          transform={`rotate(${seconds * 6} 80 80)`}
        />
        <circle
          cx="80"
          cy="80"
          r="5"
          fill="var(--savings-warm)"
          stroke="var(--surface)"
          strokeWidth="2"
        />
      </svg>
      <div className="salary-amount">
        <div className="salary-live">
          今日已赚 <span>按自然日估算</span>
        </div>
        <strong className="savings-earned">
          {amount}
          <span>.{fraction}</span>
        </strong>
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
        <div className="salary-body" data-current={current}>
          {current ? (
            <LiveSalary today={today} perSecond={rates.second} />
          ) : (
            <div className="salary-amount">
              <div className="text-sm text-secondary-foreground">
                当月实发工资
              </div>
              <strong className="savings-earned">{money(paid)}</strong>
            </div>
          )}
          <div className="savings-payday">
            <CalendarDays size={15} aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-wrap gap-x-3">
              {current && (
                <span>
                  {paid ? "实发" : "月薪"} {money(salaryCents)}
                </span>
              )}
              <span>
                {paid
                  ? paydays.map((date) => dateLabel(date)).join("、") + " 到账"
                  : `预计 ${dateLabel(expected)}发薪`}
              </span>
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
          <dl className="savings-rates">
            <div>
              <dt>每天</dt>
              <dd>{money(rates.daily)}</dd>
            </div>
            <div>
              <dt>每小时</dt>
              <dd>{money(rates.hourly)}</dd>
            </div>
            <div>
              <dt>每分钟</dt>
              <dd>{money(rates.minute, 4)}</dd>
            </div>
            <div>
              <dt>每秒</dt>
              <dd>{money(rates.second, 6)}</dd>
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
