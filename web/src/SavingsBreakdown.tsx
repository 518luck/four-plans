import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { SavingsEntry } from "../../shared/contracts";
import { CategoryIcon } from "./SavingsQuickEntry";
import { expenseShare, money, type MonthSummary } from "./savings";

export default function SavingsBreakdown({
  summary,
  onPick,
}: {
  summary: MonthSummary;
  onPick: (category: SavingsEntry["category"]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const limit = 3;
  const more =
    Math.max(
      summary.expenseCategories.length,
      summary.incomeCategories.length,
    ) > limit;
  return (
    <div className="ledger-breakdown">
      {(["expense", "income"] as const).map((kind) => {
        const income = kind === "income";
        const rows = income
          ? summary.incomeCategories
          : summary.expenseCategories;
        const total = summary[kind];
        const name = income ? "收入" : "支出";
        const Icon = income ? ArrowDownLeft : ArrowUpRight;
        return (
          <section key={kind} data-kind={kind} className="ledger-ranking">
            <header className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 font-medium">
                <Icon className="size-4" aria-hidden="true" />
                整月{name}
              </h3>
              <strong>{money(total)}</strong>
            </header>
            {!total ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                所选月份暂无{name}
              </p>
            ) : (
              <Table aria-label={name + "分类统计"}>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">分类</TableHead>
                    <TableHead scope="col" className="text-right">
                      笔数
                    </TableHead>
                    <TableHead scope="col" className="text-right">
                      金额
                    </TableHead>
                    <TableHead scope="col" className="text-right">
                      占比
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(expanded ? rows : rows.slice(0, limit)).map(
                    ({ name, amount, count }) => (
                      <TableRow
                        key={name}
                        className="cursor-pointer"
                        onClick={() => onPick(name)}
                      >
                        <TableHead scope="row">
                          <button
                            type="button"
                            className="flex items-center gap-2"
                            title={"查看" + name + "明细"}
                          >
                            <CategoryIcon category={name} />
                            {name}
                          </button>
                        </TableHead>
                        <TableCell className="text-right text-muted-foreground">
                          {count}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {money(amount)}
                        </TableCell>
                        <TableCell>
                          <div className="ledger-percent">
                            <span aria-hidden="true">
                              <span
                                style={{ width: (amount / total) * 100 + "%" }}
                              />
                            </span>
                            {expenseShare(amount, total)}
                          </div>
                        </TableCell>
                      </TableRow>
                    ),
                  )}
                </TableBody>
              </Table>
            )}
          </section>
        );
      })}
      {more && (
        <Button
          size="sm"
          variant="ghost"
          className="ledger-show-all"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "收起分类" : "展开全部分类"}
          <ChevronDown data-icon="inline-end" />
        </Button>
      )}
    </div>
  );
}
