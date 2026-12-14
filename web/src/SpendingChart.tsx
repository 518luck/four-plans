import { AnimatedMoney } from "./SavingsNumbers";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { SavingsState } from "../../shared/contracts";
import { money, spendingSeries } from "./savings";

export default function SpendingChart({
  month,
  today,
  expenses,
  onMonthChange,
}: {
  month: string;
  today: string;
  onMonthChange: (month: string) => void;
  expenses: SavingsState["monthlyExpenses"];
}) {
  const series = spendingSeries(month, expenses);
  const currentMonth = today.slice(0, 7);
  const [hovered, setHovered] = useState<string>();
  const active = series.find((row) => row.month === (hovered ?? month))!;
  const peak = Math.max(...series.map((row) => row.amountCents));
  const current = active.month === currentMonth;
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, peak)));
  const top = Math.ceil(peak / unit) * unit || 100;
  return (
    <section className="spending-chart" aria-label="月度消费对比">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="savings-section-title">月度消费对比</h2>
          {month !== currentMonth && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onMonthChange(currentMonth)}
            >
              返回本月
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-xs text-muted-foreground">
            {active.month.replace("-", "年")}月{current && " · 截至今天"}
          </span>
          <strong className="text-base tabular-nums">
            <AnimatedMoney cents={active.amountCents} />
          </strong>
        </div>
      </header>
      <div
        className="spending-plot"
        onPointerLeave={() => setHovered(undefined)}
      >
        <div aria-hidden="true" className="spending-scale">
          {[top, top / 2, 0].map((value) => (
            <span key={value}>{value / 100}</span>
          ))}
        </div>
        <div className="spending-bars">
          {peak === 0 && (
            <p className="pointer-events-none absolute inset-x-0 top-1/4 text-center text-muted-foreground">
              近 {series.length} 个月暂无支出
            </p>
          )}
          {series.map((row) => {
            const label = row.month.replace("-", "年") + "月";
            return (
              <button
                key={row.month}
                type="button"
                aria-label={label + "支出 " + money(row.amountCents)}
                aria-pressed={month === row.month}
                data-highlight={row.month === active.month}
                onPointerMove={(event) => {
                  if (event.pointerType === "mouse") setHovered(row.month);
                }}
                onFocus={() => setHovered(row.month)}
                onBlur={() => setHovered(undefined)}
                onClick={() => onMonthChange(row.month)}
              >
                <span
                  className="spending-column"
                  style={{
                    height: (row.amountCents / top) * 100 + "%",
                    minHeight: row.amountCents ? 2 : 0,
                  }}
                />
                <span className="spending-label">
                  {Number(row.month.slice(5))}
                  <span>月</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
