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
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="text-xs text-secondary-foreground">
          今日已赚 · 按自然日估算
        </div>
        <strong className="savings-earned">
          {money(seconds * perSecond, 4)}
        </strong>
      </div>
      <svg
        viewBox="0 0 72 72"
        className="savings-dial"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
      >
        <circle
          cx="36"
          cy="36"
          r="34"
          fill="var(--surface)"
          strokeOpacity=".28"
        />
        {Array.from(
          { length: 60 },
          (_, i) =>
            i % 5 !== 0 && (
              <path
                key={i}
                transform={`rotate(${i * 6} 36 36)`}
                d="M36 7v1"
                opacity=".35"
              />
            ),
        )}
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${i * 30} 36 36)`}
            d="M36 7v3"
            strokeWidth="2"
            opacity=".6"
          />
        ))}
        <path
          d="M36 36V22"
          strokeWidth="3"
          transform={`rotate(${seconds / 120} 36 36)`}
        />
        <path
          d="M36 36V16"
          strokeWidth="2"
          transform={`rotate(${seconds / 10} 36 36)`}
        />
        <path
          d="M36 43V12"
          stroke="var(--savings-warm)"
          strokeWidth="1.5"
          transform={`rotate(${seconds * 6} 36 36)`}
        />
        <circle cx="36" cy="36" r="2.5" fill="currentColor" />
      </svg>
    </div>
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
            variant="ghost"
            onClick={current ? onSetup : () => onRecord("")}
          >
            {salaryCents > 0 && <Settings2 data-icon="inline-start" />}
            {!current ? "补记工资" : salary ? "工资设置" : "设置月薪"}
          </Button>
        )}
      </header>

      {salaryCents > 0 ? (
        <>
          {current ? (
            <LiveSalary today={today} perSecond={rates.second} />
          ) : (
            <div>
              <div className="text-xs text-secondary-foreground">
                当月实发工资
              </div>
              <strong className="savings-earned">{money(paid)}</strong>
            </div>
          )}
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
          <div className="savings-payday">
            <CalendarDays size={15} aria-hidden="true" />
            <span className="flex-1">
              {current && `${paid ? "实发" : "月薪"} ${money(salaryCents)} · `}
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
        </>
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
