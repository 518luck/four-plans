import { useEffect, useState } from "react";
import { CalendarDays, Settings2, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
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
        <circle cx="36" cy="36" r="33" opacity=".25" />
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
  summary,
  salary,
  today,
  onSetup,
  onRecord,
}: {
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
    <Card className="savings-clock" size="sm">
      <CardHeader className="items-center">
        <CardTitle>
          <h2 className="savings-section-title">
            <Timer aria-hidden="true" />
            工资时钟
          </h2>
        </CardTitle>
        {current && salaryCents > 0 && (
          <CardAction>
            <Button size="sm" variant="ghost" onClick={onSetup}>
              <Settings2 data-icon="inline-start" />
              {salary ? "工资设置" : "设置月薪"}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex-1 justify-between">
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
                {current &&
                  `${paid ? "实发" : "月薪"} ${money(salaryCents)} · `}
                {paid
                  ? paydays.map((date) => dateLabel(date)).join("、") + " 到账"
                  : `预计 ${dateLabel(expected)}发薪`}
              </span>
              {!paid && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onRecord(expected > today ? today : expected)}
                >
                  记工资
                </Button>
              )}
            </div>
          </>
        ) : (
          <div className="my-auto flex flex-col items-start gap-3">
            <p className="text-lg font-medium">
              {current ? "每一秒，赚了多少钱？" : "这个月还没有工资记录"}
            </p>
            <p className="text-sm text-secondary-foreground">
              {current
                ? "填写到手月薪和发薪日，查看每天、每小时、每分钟和每秒的收入。"
                : "补记实际到账的工资，就能查看这个月的收入拆解。"}
            </p>
            <Button
              variant="outline"
              onClick={current ? onSetup : () => onRecord("")}
            >
              {current ? "设置月薪" : "补记工资"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
