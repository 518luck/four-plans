import { useRef, useState, type ReactNode } from "react";
import { CalendarSync, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import type { SavingsEntry } from "../../shared/contracts";
import SavingsQuickEntry, { CategoryIcon } from "./SavingsQuickEntry";
import DatePicker from "./DatePicker";
import SavingsFilters from "./SavingsFilters";
import { LedgerTotals } from "./SavingsOverview";
import { dateLabel } from "./dateLabels";
import {
  expenseShare,
  groupByDay,
  matchesEntryFilter,
  money,
  allEntries,
  type MonthSummary,
} from "./savings";

export default function SavingsLedger({
  pending,
  chart,
  overview,
  summary,
  month,
  onMonthChange,
  settings,
  showSettings,
  onStartEntry,
  entries,
  today,
  defaultDate,
  onSaved,
  onUnauthorized,
  onEdit,
  onDelete,
}: {
  pending: ReactNode;
  chart: ReactNode;
  overview: ReactNode;
  summary: MonthSummary;
  month: string;
  onMonthChange: (month: string) => void;
  settings: ReactNode;
  showSettings: boolean;
  onStartEntry: () => void;
  entries: SavingsEntry[];
  today: string;
  defaultDate: string;
  onSaved: (month: string) => void;
  onUnauthorized: () => void;
  onEdit: (item: SavingsEntry) => void;
  onDelete: (item: SavingsEntry) => void;
}) {
  const amountRef = useRef<HTMLInputElement>(null);
  const [pickedDate, setPickedDate] = useState("");
  const date = pickedDate || defaultDate;
  const [filter, setFilter] = useState(allEntries);
  const filtering =
    filter.kind !== "all" || filter.category !== "all" || !!filter.query.trim();
  const visible = filtering
    ? entries.filter((entry) => matchesEntryFilter(entry, filter))
    : entries;
  const days = groupByDay(visible);
  const incomeTotal = days.reduce((sum, [, day]) => sum + day.income, 0);
  const expenseTotal = days.reduce((sum, [, day]) => sum + day.expense, 0);

  function focusEntry() {
    onStartEntry();
    requestAnimationFrame(() => amountRef.current?.focus());
  }

  function renderEntry(item: SavingsEntry, recent: boolean) {
    const income = item.kind === "income";
    return (
      <div
        key={item.id}
        className="savings-transaction flex items-center gap-1"
      >
        <button
          className="savings-row min-w-0 flex-1"
          type="button"
          onClick={() => onEdit(item)}
        >
          <span className="savings-icon" data-kind={item.kind}>
            <CategoryIcon category={item.category} />
          </span>
          <span
            className={
              recent
                ? "flex min-w-0 flex-1 items-center gap-2"
                : "ledger-description"
            }
          >
            <span className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{item.category}</span>
              {!recent && item.kind === "fixed" && (
                <span className="ledger-fixed">
                  <CalendarSync aria-hidden="true" />
                  固定
                </span>
              )}
              {recent && (
                <time
                  className="text-xs text-muted-foreground"
                  dateTime={item.date}
                >
                  {item.date === today ? "今天" : item.date.slice(5)}
                </time>
              )}
            </span>
            {item.note && (
              <span
                className={
                  recent
                    ? "truncate text-xs text-muted-foreground"
                    : "text-xs text-muted-foreground wrap-anywhere"
                }
              >
                {item.note}
              </span>
            )}
          </span>
          <strong className={income ? "savings-income" : undefined}>
            {income ? "+" : "−"}
            {money(item.amountCents)}
          </strong>
          <span className="sr-only">编辑</span>
        </button>
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground hover:text-destructive"
          title="删除收支"
          aria-label={`删除${item.category} ${money(item.amountCents)}`}
          onClick={() => onDelete(item)}
        >
          <Trash2 />
        </Button>
      </div>
    );
  }

  return (
    <>
      <div hidden={showSettings} className="savings-entry-panel">
        <div className="savings-grid savings-dashboard">
          <div className="savings-ledger flex min-w-0 flex-col">
            <SavingsQuickEntry
              amountRef={amountRef}
              date={date}
              today={today}
              onDateChange={setPickedDate}
              onUnauthorized={onUnauthorized}
              onSaved={(entry) => {
                if (!matchesEntryFilter(entry, filter)) setFilter(allEntries);
                setPickedDate("");
                onSaved(date.slice(0, 7));
              }}
            />
            <h2 className="pt-2 pb-1 text-sm font-medium">最近记录</h2>
            <div className="savings-recent savings-scroll">
              {entries.length ? (
                entries.map((item) => renderEntry(item, true))
              ) : (
                <p className="py-2 text-muted-foreground">
                  所选月份暂无收支记录。
                </p>
              )}
            </div>
          </div>
          {pending}
          {chart}
          <div className="savings-summary min-w-0">{overview}</div>
        </div>
      </div>
      {showSettings && (
        <div className="savings-grid savings-book">
          <div className="savings-book-main">
            <LedgerTotals
              month={month}
              summary={summary}
              kind={filter.kind}
              onKindChange={(kind) => setFilter({ ...filter, kind })}
            />
            <section className="savings-details">
              <header className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2>
                    <button
                      type="button"
                      className="savings-section-title"
                      onClick={focusEntry}
                      title="点击输入金额"
                    >
                      收支明细
                    </button>
                  </h2>
                  <span role="status" className="text-xs text-muted-foreground">
                    {visible.length} 笔
                  </span>
                </div>
                <DatePicker
                  type="month"
                  label="账本月份"
                  hideLabel
                  value={month}
                  max={today.slice(0, 7)}
                  onChange={onMonthChange}
                />
              </header>
              <SavingsFilters
                entries={entries}
                filter={filter}
                onChange={setFilter}
              />
              {filtering && (
                <div className="ledger-results" role="status">
                  {visible.length > 0 && (
                    <>
                      <span>筛选合计</span>
                      {incomeTotal > 0 && (
                        <span>收入 {money(incomeTotal)}</span>
                      )}
                      {expenseTotal > 0 && (
                        <span>
                          支出 {money(expenseTotal)} · 占月支出{" "}
                          {expenseShare(expenseTotal, summary.expense)}
                        </span>
                      )}
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => setFilter(allEntries)}
                  >
                    重置筛选
                  </Button>
                </div>
              )}
              {days.length === 0 && (
                <Empty className="px-1 py-6">
                  {entries.length ? (
                    <EmptyHeader>
                      <EmptyDescription>
                        没有符合筛选条件的记录
                      </EmptyDescription>
                    </EmptyHeader>
                  ) : (
                    <Button
                      variant="ghost"
                      className="savings-first w-full"
                      onClick={focusEntry}
                    >
                      这个月还没有记录，点此记第一笔
                    </Button>
                  )}
                </Empty>
              )}
              {days.map(([date, day]) => (
                <section key={date} aria-label={date}>
                  <div className="savings-day">
                    <h3>
                      {date === today && "今天 · "}
                      {dateLabel(date, true)}
                    </h3>
                    <div className="ml-auto flex flex-wrap gap-x-3">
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
                      onClick={() => {
                        setPickedDate(date);
                        focusEntry();
                      }}
                    >
                      <Plus />
                    </Button>
                  </div>
                  {day.entries.map((item) => renderEntry(item, false))}
                </section>
              ))}
            </section>
          </div>
          <div className="savings-settings min-w-0">{settings}</div>
        </div>
      )}
    </>
  );
}
