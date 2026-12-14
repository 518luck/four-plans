import NumberFlow from "@number-flow/react";
import { AnimatedMoney, AnimatedShare } from "./SavingsNumbers";
import { useRef, useState, type ReactNode } from "react";
import {
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
import SavingsBreakdown from "./SavingsBreakdown";
import SavingsFilters from "./SavingsFilters";
import SavingsSelection from "./SavingsSelection";
import { FilterToggleGroup } from "./interactions";
import { dateLabel } from "./dateLabels";
import {
  allEntries,
  expenseShare,
  ledgerPage,
  money,
  type CategoryMetric,
  type EntryFilter,
  type MonthSummary,
} from "./savings";

const labels = { fixed: "固定开支", variable: "普通支出", income: "收入" };

export default function SavingsTable({
  entries,
  today,
  monthPicker,
  summary,
  onDeleteMany,
  filter,
  onFilter,
  onAdd,
  onEdit,
  onDelete,
}: {
  entries: SavingsEntry[];
  today: string;
  monthPicker: ReactNode;
  summary: MonthSummary;
  onDeleteMany: (items: SavingsEntry[]) => Promise<boolean>;
  filter: EntryFilter;
  onFilter: (filter: EntryFilter) => void;
  onAdd: (date?: string) => void;
  onEdit: (item: SavingsEntry) => void;
  onDelete: (item: SavingsEntry) => void;
}) {
  const [metric, setMetric] = useState<CategoryMetric>("amount");
  const [showCharts, setShowCharts] = useState(true);
  const [requestedPage, setPage] = useState(1);
  const controls = useRef<HTMLDivElement>(null);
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
    matches,
  } = ledgerPage(entries, filter, requestedPage);

  const [selection, setSelection] = useState(new Set<SavingsEntry>());
  const selected = matches.filter((entry) => selection.has(entry));
  const rows = matches.slice(start, end);
  const pageSelected = rows.every((entry) => selection.has(entry));

  function selectRows(items: SavingsEntry[], checked: boolean) {
    const next = new Set(selected);
    for (const item of items) {
      if (checked) next.add(item);
      else next.delete(item);
    }
    setSelection(next);
  }

  function changeFilter(next: EntryFilter) {
    setSelection(new Set());
    onFilter(next);
    setPage(1);
  }

  function changePage(next: number) {
    setPage(next);
    if (controls.current && controls.current.getBoundingClientRect().top < 0)
      controls.current.scrollIntoView({ block: "start" });
  }

  return (
    <section className="savings-book savings-details">
      <Collapsible open={showCharts} onOpenChange={setShowCharts}>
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
              <NumberFlow value={count} /> 笔
            </span>
          </div>
          {entries.length > 0 && showCharts && (
            <FilterToggleGroup<CategoryMetric>
              className="segmented-control ledger-metric"
              ariaLabel="分类占比统计方式"
              value={metric}
              onChange={setMetric}
              items={[
                { value: "amount", label: "按金额" },
                { value: "count", label: "按笔数" },
              ]}
            />
          )}
          <div className="flex items-center gap-2">
            {entries.length > 0 && (
              <CollapsibleTrigger
                aria-label="分类统计"
                title="分类统计"
                render={
                  <Button variant="outline" className="ledger-chart-toggle" />
                }
              >
                <ChartNoAxesColumn data-icon="inline-start" />
                <span>分类统计</span>
              </CollapsibleTrigger>
            )}
            {monthPicker}
          </div>
        </header>
        {entries.length > 0 && (
          <CollapsibleContent>
            <SavingsBreakdown
              metric={metric}
              summary={summary}
              onPick={(category) => {
                changeFilter({ ...allEntries, category });
                controls.current?.scrollIntoView({ block: "start" });
              }}
            />
          </CollapsibleContent>
        )}
      </Collapsible>
      <div className="ledger-controls" ref={controls}>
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
                  <strong className="savings-income">
                    <AnimatedMoney cents={income} />
                  </strong>
                </span>
              )}
              {expense > 0 && (
                <span>
                  支出{" "}
                  <strong>
                    <AnimatedMoney cents={expense} />
                  </strong>
                  {filtering && (
                    <>
                      {" "}
                      · 占月支出{" "}
                      <AnimatedShare
                        share={expenseShare(expense, summary.expense)}
                      />
                    </>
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
      {selected.length > 0 && (
        <SavingsSelection
          selected={selected}
          matches={matches}
          filtering={filtering}
          onSelect={(items) => setSelection(new Set(items))}
          onDeleteMany={onDeleteMany}
        />
      )}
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
              <TableHead scope="col" className="ledger-check">
                <Checkbox
                  aria-label="全选本页"
                  title="全选本页"
                  checked={pageSelected}
                  indeterminate={
                    !pageSelected && rows.some((entry) => selection.has(entry))
                  }
                  onCheckedChange={(checked) => selectRows(rows, checked)}
                />
              </TableHead>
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
                <TableHead colSpan={6} scope="rowgroup" className="py-1">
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
                  data-state={selection.has(item) ? "selected" : undefined}
                  className="ledger-entry cursor-pointer"
                  onClick={() => onEdit(item)}
                >
                  <TableCell
                    className="ledger-check cursor-default"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <Checkbox
                      aria-label={`选择${item.date} ${item.category} ${money(item.amountCents)}`}
                      checked={selection.has(item)}
                      onCheckedChange={(checked) => selectRows([item], checked)}
                    />
                  </TableCell>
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
