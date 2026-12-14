import { useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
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
import SavingsFilters from "./SavingsFilters";
import { dateLabel } from "./dateLabels";
import {
  allEntries,
  expenseShare,
  ledgerPage,
  money,
  type EntryFilter,
} from "./savings";

const labels = { fixed: "固定开支", variable: "普通支出", income: "收入" };

export default function SavingsTable({
  entries,
  today,
  monthPicker,
  monthlyExpense,
  filter,
  onFilter,
  onAdd,
  onEdit,
  onDelete,
}: {
  entries: SavingsEntry[];
  today: string;
  monthPicker: ReactNode;
  monthlyExpense: number;
  filter: EntryFilter;
  onFilter: (filter: EntryFilter) => void;
  onAdd: (date?: string) => void;
  onEdit: (item: SavingsEntry) => void;
  onDelete: (item: SavingsEntry) => void;
}) {
  const [requestedPage, setPage] = useState(1);
  const section = useRef<HTMLElement>(null);
  const {
    page,
    pageCount,
    start,
    end,
    count,
    days,
    income,
    expense,
    filtering,
  } = ledgerPage(entries, filter, requestedPage);

  function changeFilter(next: EntryFilter) {
    onFilter(next);
    setPage(1);
  }

  function changePage(next: number) {
    setPage(next);
    if (section.current && section.current.getBoundingClientRect().top < 0)
      section.current.scrollIntoView({ block: "start" });
  }

  return (
    <section className="savings-book savings-details" ref={section}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2>
            <button
              type="button"
              className="savings-section-title"
              onClick={() => onAdd()}
              title="点击输入金额"
            >
              收支明细
            </button>
          </h2>
          <span role="status" className="text-sm text-muted-foreground">
            {count} 笔
          </span>
        </div>
        {monthPicker}
      </header>
      <div className="ledger-controls">
        <SavingsFilters
          entries={entries}
          filter={filter}
          onChange={changeFilter}
        />
        <div className="ledger-results" role="status">
          {count > 0 && (
            <>
              <span>{filtering ? "筛选合计" : "整月合计"}</span>
              {income > 0 && (
                <span>
                  收入{" "}
                  <strong className="savings-income">{money(income)}</strong>
                </span>
              )}
              {expense > 0 && (
                <span>
                  支出 <strong>{money(expense)}</strong>
                  {filtering && (
                    <> · 占月支出 {expenseShare(expense, monthlyExpense)}</>
                  )}
                </span>
              )}
            </>
          )}
          {filtering && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => changeFilter(allEntries)}
            >
              重置筛选
            </Button>
          )}
        </div>
      </div>
      {count === 0 ? (
        <Empty className="px-1 py-6">
          {entries.length ? (
            <EmptyHeader>
              <EmptyDescription>没有符合筛选条件的记录</EmptyDescription>
            </EmptyHeader>
          ) : (
            <Button
              variant="ghost"
              className="savings-first w-full"
              onClick={() => onAdd()}
            >
              这个月还没有记录，点此记第一笔
            </Button>
          )}
        </Empty>
      ) : (
        <Table className="ledger-table table-fixed" aria-label="收支明细">
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="ledger-category">
                分类
              </TableHead>
              <TableHead scope="col" className="ledger-type">
                收支类型
              </TableHead>
              <TableHead scope="col" className="ledger-note">
                备注
              </TableHead>
              <TableHead scope="col" className="ledger-amount text-right">
                金额
              </TableHead>
              <TableHead scope="col" className="ledger-actions text-center">
                操作
              </TableHead>
            </TableRow>
          </TableHeader>
          {days.map(([date, day]) => (
            <TableBody key={date}>
              <TableRow>
                <TableHead colSpan={5} scope="rowgroup" className="py-1">
                  <div className="savings-day">
                    <time dateTime={date}>
                      {date === today && "今天 · "}
                      {dateLabel(date, true)}
                    </time>
                    <div className="flex flex-wrap gap-x-3">
                      {day.income > 0 && <span>收入 {money(day.income)}</span>}
                      {day.expense > 0 && (
                        <span>支出 {money(day.expense)}</span>
                      )}
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={dateLabel(date) + "记一笔"}
                      title={"记在" + dateLabel(date)}
                      onClick={() => onAdd(date)}
                    >
                      <Plus />
                    </Button>
                  </div>
                </TableHead>
              </TableRow>
              {day.entries.map((item) => (
                <TableRow
                  key={item.id}
                  className="ledger-entry cursor-pointer"
                  onClick={() => onEdit(item)}
                >
                  <TableCell>
                    <div className="flex items-center gap-2 font-medium">
                      <span className="savings-icon" data-kind={item.kind}>
                        <CategoryIcon category={item.category} />
                      </span>
                      {item.category}
                    </div>
                    <div className="ledger-compact text-xs text-muted-foreground">
                      {labels[item.kind]}
                      {item.note && " · " + item.note}
                    </div>
                  </TableCell>
                  <TableCell className="ledger-type">
                    <span data-kind={item.kind}>{labels[item.kind]}</span>
                  </TableCell>
                  <TableCell className="ledger-note text-muted-foreground">
                    {item.note || "—"}
                  </TableCell>
                  <TableCell className="ledger-amount text-right font-semibold">
                    <span
                      className={
                        item.kind === "income" ? "savings-income" : undefined
                      }
                    >
                      {item.kind === "income" ? "+" : "−"}
                      {money(item.amountCents)}
                    </span>
                  </TableCell>
                  <TableCell className="ledger-actions">
                    <div className="flex justify-center text-muted-foreground">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="编辑收支"
                        aria-label={`编辑${item.category} ${money(item.amountCents)}`}
                        aria-haspopup="dialog"
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="删除收支"
                        className="hover:text-destructive"
                        aria-label={`删除${item.category} ${money(item.amountCents)}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onDelete(item);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          ))}
        </Table>
      )}
      {pageCount > 1 && (
        <nav
          aria-label="收支明细分页"
          className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"
        >
          <span role="status">
            {start + 1}–{end} / {count} 笔
          </span>
          <div className="flex items-center gap-2">
            第 {page} / {pageCount} 页
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="上一页"
              disabled={page === 1}
              onClick={() => changePage(page - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="下一页"
              disabled={page === pageCount}
              onClick={() => changePage(page + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        </nav>
      )}
    </section>
  );
}
