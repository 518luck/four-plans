import {
  ArrowDownLeft,
  ArrowUpRight,
  ChartNoAxesColumn,
  ChevronRight,
  Landmark,
  PiggyBank,
  Plus,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
    <Card className="savings-overview" size="sm">
      <CardContent className="flex-1 justify-between gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm text-secondary-foreground">
              {current ? "本月结余" : "当月结余"}
            </h2>
            <strong className="savings-balance">{money(balance)}</strong>
          </div>
          {current && (
            <div className="flex flex-col gap-1 text-right">
              <span className="text-xs text-secondary-foreground">
                今日支出
              </span>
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
              <span>固定支出 {money(fixed)}</span>
              <span>非固定支出 {money(variable)}</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function SpendingCategories({ summary }: { summary: MonthSummary }) {
  if (!summary.expense) return null;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <h2 className="savings-section-title">
            <ChartNoAxesColumn aria-hidden="true" />
            支出去向
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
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
      </CardContent>
    </Card>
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
    <Card size="sm">
      <CardHeader className="items-center">
        <CardTitle>
          <h2 className="savings-section-title">
            <PiggyBank aria-hidden="true" />
            我的存款
          </h2>
        </CardTitle>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => onOpen()}>
            <Plus data-icon="inline-start" />
            添加存款
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {assets.length === 0 ? (
          <p className="text-sm text-secondary-foreground">
            分别记录固定积蓄和灵活存款。
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-xs text-secondary-foreground">
                当前总额
              </span>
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
      </CardContent>
    </Card>
  );
}
