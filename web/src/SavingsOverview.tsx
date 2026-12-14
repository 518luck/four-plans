import { AnimatedMoney, AnimatedShare } from "./SavingsNumbers";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Landmark,
  Wallet,
} from "lucide-react";
import SavingsAccountHeader from "./SavingsAccountHeader";
import type { SavingsAsset, SavingsLoan } from "../../shared/contracts";
import {
  assetTotals,
  expenseShare,
  loanDueLabel,
  money,
  summarizeLoans,
  type MonthSummary,
} from "./savings";

export function MonthOverview({
  summary,
  onOpenLedger,
}: {
  summary: MonthSummary;
  onOpenLedger: (kind: "fixed" | "variable") => void;
}) {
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
          <strong className="savings-balance">
            <AnimatedMoney cents={balance} />
          </strong>
        </div>
        {current && (
          <div className="flex flex-col gap-1 text-right">
            <span className="text-xs text-secondary-foreground">今日支出</span>
            <strong className="text-lg font-medium">
              <AnimatedMoney cents={todayExpense} />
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
          <dd>
            <AnimatedMoney cents={income} />
          </dd>
        </div>
        <div>
          <dt>
            <ArrowUpRight className="savings-expense" />
            支出
          </dt>
          <dd>
            <AnimatedMoney cents={expense} />
          </dd>
        </div>
        <div>
          <dt>日均支出 · {elapsedDays} 天</dt>
          <dd>
            <AnimatedMoney cents={average} />
          </dd>
        </div>
      </dl>
      {expense > 0 && (
        <div>
          <div className="savings-bar" aria-hidden="true">
            <span style={{ flex: fixed }} />
            <span style={{ flex: variable }} />
          </div>
          <div className="savings-legend">
            <button
              type="button"
              title="查看固定开支明细"
              onClick={() => onOpenLedger("fixed")}
            >
              固定开支 <AnimatedMoney cents={fixed} /> ·{" "}
              <AnimatedShare share={expenseShare(fixed, expense)} />
            </button>
            <button
              type="button"
              title="查看普通支出明细"
              onClick={() => onOpenLedger("variable")}
            >
              普通支出 <AnimatedMoney cents={variable} /> ·{" "}
              <AnimatedShare share={expenseShare(variable, expense)} />
            </button>
          </div>
        </div>
      )}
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
      <SavingsAccountHeader
        kind="loans"
        empty={!loans.length}
        onAdd={() => onOpen()}
      />
      {rows.length > 0 && (
        <>
          <dl className="savings-metrics">
            <div>
              <dt>应还总额</dt>
              <dd>
                <AnimatedMoney cents={total} />
              </dd>
            </div>
            <div>
              <dt>剩余待还</dt>
              <dd>
                <AnimatedMoney cents={remaining} />
              </dd>
            </div>
            <div>
              <dt>每月应还</dt>
              <dd className="savings-expense">
                <AnimatedMoney cents={monthly} />
              </dd>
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
      <SavingsAccountHeader
        kind="assets"
        empty={!assets.length}
        onAdd={() => onOpen()}
      />

      {assets.length > 0 && (
        <>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-xs text-secondary-foreground">当前总额</span>
            <strong className="text-2xl font-semibold tracking-tight wrap-anywhere">
              <AnimatedMoney cents={total} />
            </strong>
          </div>
          <dl className="savings-assets">
            <div>
              <dt>
                <Landmark />
                固定积蓄
              </dt>
              <dd>
                <AnimatedMoney cents={fixed} />
              </dd>
            </div>
            <div>
              <dt>
                <Wallet />
                灵活存款
              </dt>
              <dd>
                <AnimatedMoney cents={liquid} />
              </dd>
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
