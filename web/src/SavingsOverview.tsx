import type { ReactNode } from "react";
import {
  ChartPie,
  CreditCard,
  PiggyBank,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Landmark,
  Plus,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SavingsAsset, SavingsLoan } from "../../shared/contracts";
import {
  assetTotals,
  expenseShare,
  loanDueLabel,
  money,
  summarizeLoans,
  type MonthSummary,
} from "./savings";

function ExpenseBar({ summary }: { summary: MonthSummary }) {
  return (
    <div className="savings-bar" aria-hidden="true">
      <span style={{ flex: summary.fixed }} />
      <span style={{ flex: summary.variable }} />
    </div>
  );
}

export function LedgerTotals({
  summary,
  monthPicker,
  onOpenLedger,
}: {
  summary: MonthSummary;
  monthPicker: ReactNode;
  onOpenLedger: (kind: "all" | "fixed" | "variable") => void;
}) {
  return (
    <section aria-label="月度收支" className="ledger-summary">
      <header className="flex items-center justify-between gap-2">
        {monthPicker}
        <Button size="sm" variant="ghost" onClick={() => onOpenLedger("all")}>
          查看明细 <ChevronRight data-icon="inline-end" />
        </Button>
      </header>
      <dl className="savings-totals">
        <div>
          <dt>
            <Wallet aria-hidden="true" />
            月结余
          </dt>
          <dd>{money(summary.balance)}</dd>
        </div>
        <div>
          <dt>
            <ArrowDownLeft className="savings-income" aria-hidden="true" />
            收入
          </dt>
          <dd>{money(summary.income)}</dd>
        </div>
        <div>
          <dt>
            <ArrowUpRight className="savings-expense" aria-hidden="true" />
            支出
          </dt>
          <dd>{money(summary.expense)}</dd>
        </div>
      </dl>
      {summary.expense > 0 && (
        <div className="ledger-split">
          <ExpenseBar summary={summary} />
          <div className="ledger-shares">
            {(["fixed", "variable"] as const).map((value) => (
              <button
                key={value}
                type="button"
                title={
                  value === "fixed" ? "查看固定开支明细" : "查看普通支出明细"
                }
                onClick={() => onOpenLedger(value)}
              >
                <span>{value === "fixed" ? "固定开支" : "普通支出"}</span>
                <strong>{expenseShare(summary[value], summary.expense)}</strong>
                <span>{money(summary[value])}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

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
          <ExpenseBar summary={summary} />
          <div className="savings-legend">
            <span>
              固定开支 {money(fixed)} · {expenseShare(fixed, expense)}
            </span>
            <span>
              普通支出 {money(variable)} · {expenseShare(variable, expense)}
            </span>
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
      {summary.expenseCategories.map(({ name, amount }) => {
        const percent = (amount / summary.expense) * 100;
        return (
          <div key={name} className="flex flex-col gap-1.5">
            <div className="flex items-baseline gap-2">
              <span>{name}</span>
              <span className="flex-1 text-xs text-muted-foreground">
                {expenseShare(amount, summary.expense)}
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

export function SavingsLoans({
  loans,
  currentMonth,
  onOpen,
}: {
  loans: SavingsLoan[];
  currentMonth: string;
  onOpen: (loan?: SavingsLoan) => void;
}) {
  const { total, remaining, monthly, rows } = summarizeLoans(loans);
  return (
    <section>
      <header className="flex items-center justify-between gap-2">
        <h2 className="savings-section-title">
          <CreditCard aria-hidden="true" />
          我的贷款
        </h2>
        <Button
          variant="ghost"
          size="sm"
          aria-label="添加贷款"
          onClick={() => onOpen()}
        >
          <Plus data-icon="inline-start" />
          添加
        </Button>
      </header>
      {rows.length > 0 && (
        <>
          <dl className="savings-metrics">
            <div>
              <dt>应还总额</dt>
              <dd>{money(total)}</dd>
            </div>
            <div>
              <dt>剩余待还</dt>
              <dd>{money(remaining)}</dd>
            </div>
            <div>
              <dt>每月应还</dt>
              <dd className="savings-expense">{money(monthly)}</dd>
            </div>
          </dl>
          <div>
            {rows.map(({ loan, balance, due }) => (
              <button
                key={loan.id}
                type="button"
                className="savings-row"
                onClick={() => onOpen(loan)}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{loan.name}</span>
                    {balance > 0 && (
                      <span className="text-xs text-secondary-foreground">
                        {loanDueLabel(loan.dueDay, currentMonth)}
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    总额 {money(loan.amountCents)}
                  </span>
                </span>
                <span className="flex max-w-1/2 flex-col gap-1 text-right">
                  <span className="font-medium">
                    {!balance
                      ? "已结清"
                      : (due < loan.monthlyCents ? "尾款 " : "每月 ") +
                        money(due)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    待还 {money(balance)}
                  </span>
                </span>
                <ChevronRight size={15} aria-hidden="true" />
                <span className="sr-only">编辑贷款</span>
              </button>
            ))}
          </div>
        </>
      )}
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

        <Button
          variant="ghost"
          size="sm"
          aria-label="添加存款"
          onClick={() => onOpen()}
        >
          <Plus data-icon="inline-start" />
          添加
        </Button>
      </header>

      {assets.length > 0 && (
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
