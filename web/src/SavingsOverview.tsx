import {
  ChartPie,
  PiggyBank,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Landmark,
  Plus,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SavingsAsset } from "../../shared/contracts";
import { assetTotals, money, type MonthSummary } from "./savings";

export function MonthOverview({ summary }: { summary: MonthSummary }) {
  const {
    balance,
    income,
    expense,
    todayExpense,
    fixed,
    variable,
    average,
    current,
    elapsedDays,
  } = summary;
  return (
    <section className="savings-overview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm text-secondary-foreground">
            {current ? "本月结余" : "当月结余"}
          </h2>
          <strong className="savings-balance">{money(balance)}</strong>
        </div>
        {current && (
          <div className="flex flex-col gap-1 text-right">
            <span className="text-xs text-secondary-foreground">今日支出</span>
            <strong className="text-lg font-medium">
              {money(todayExpense)}
            </strong>
          </div>
        )}
      </div>
      <dl className="savings-metrics">
        <div>
          <dt>
            <ArrowDownLeft className="savings-income" />
            收入
          </dt>
          <dd>{money(income)}</dd>
        </div>
        <div>
          <dt>
            <ArrowUpRight className="savings-expense" />
            支出
          </dt>
          <dd>{money(expense)}</dd>
        </div>
        <div>
          <dt>日均支出 · {elapsedDays} 天</dt>
          <dd>{money(average)}</dd>
        </div>
      </dl>
      {expense > 0 && (
        <div>
          <div className="savings-bar" aria-hidden="true">
            <span style={{ width: (fixed / expense) * 100 + "%" }} />
            <span style={{ width: (variable / expense) * 100 + "%" }} />
          </div>
          <div className="savings-legend">
            <span>固定开支 {money(fixed)}</span>
            <span>普通支出 {money(variable)}</span>
          </div>
        </div>
      )}
    </section>
  );
}

export function SpendingCategories({ summary }: { summary: MonthSummary }) {
  return (
    <section>
      <h2 className="savings-section-title">
        <ChartPie aria-hidden="true" />
        支出去向
      </h2>

      {!summary.expense && (
        <p className="text-muted-foreground">所选月份暂无支出。</p>
      )}
      {summary.categories.map(([name, amount]) => {
        const percent = (amount / summary.expense) * 100;
        return (
          <div key={name} className="flex flex-col gap-1.5">
            <div className="flex items-baseline gap-2">
              <span>{name}</span>
              <span className="flex-1 text-xs text-muted-foreground">
                {percent < 1 ? "<1" : Math.round(percent)}%
              </span>
              <span>{money(amount)}</span>
            </div>
            <div className="savings-bar" aria-hidden="true">
              <span style={{ width: percent + "%" }} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function SavingsAssets({
  assets,
  onOpen,
}: {
  assets: SavingsAsset[];
  onOpen: (asset?: SavingsAsset) => void;
}) {
  const { total, fixed, liquid } = assetTotals(assets);
  return (
    <section>
      <header className="flex items-center justify-between gap-2">
        <h2 className="savings-section-title">
          <PiggyBank aria-hidden="true" />
          我的存款
        </h2>

        <Button variant="ghost" size="sm" onClick={() => onOpen()}>
          <Plus data-icon="inline-start" />
          添加存款
        </Button>
      </header>

      {assets.length === 0 ? (
        <p className="text-sm text-secondary-foreground">
          分别记录固定积蓄和灵活存款。
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-xs text-secondary-foreground">当前总额</span>
            <strong className="text-2xl font-semibold tracking-tight wrap-anywhere">
              {money(total)}
            </strong>
          </div>
          <dl className="savings-assets">
            <div>
              <dt>
                <Landmark />
                固定积蓄
              </dt>
              <dd>{money(fixed)}</dd>
            </div>
            <div>
              <dt>
                <Wallet />
                灵活存款
              </dt>
              <dd>{money(liquid)}</dd>
            </div>
          </dl>
          <div>
            {assets.map((asset) => (
              <button
                key={asset.id}
                type="button"
                className="savings-row"
                onClick={() => onOpen(asset)}
              >
                <span className="flex-1 wrap-anywhere">{asset.name}</span>
                <span className="text-xs text-muted-foreground">
                  {asset.kind === "fixed" ? "固定" : "灵活"}
                </span>
                <strong>{money(asset.amountCents)}</strong>
                <ChevronRight size={15} aria-hidden="true" />
                <span className="sr-only">编辑</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
