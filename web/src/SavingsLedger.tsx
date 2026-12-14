import { useRef, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SavingsEntry } from "../../shared/contracts";
import SavingsQuickEntry, { CategoryIcon } from "./SavingsQuickEntry";
import DatePicker from "./DatePicker";
import SavingsTable from "./SavingsTable";
import type { SavingsView } from "./SidebarQuickRail";
import { LedgerTotals, SpendingCategories } from "./SavingsOverview";
import {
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
  view,
  onNavigate,
  entries,
  today,
  defaultDate,
  onSaved,
  onUnauthorized,
  onEdit,
  onDelete,
  onDeleteMany,
}: {
  pending: ReactNode;
  chart: ReactNode;
  overview: ReactNode;
  summary: MonthSummary;
  month: string;
  onMonthChange: (month: string) => void;
  settings: ReactNode;
  view: SavingsView;
  onNavigate: (view: SavingsView) => void;
  entries: SavingsEntry[];
  today: string;
  defaultDate: string;
  onSaved: (month: string) => void;
  onUnauthorized: () => void;
  onEdit: (item: SavingsEntry) => void;
  onDelete: (item: SavingsEntry) => void;
  onDeleteMany: (items: SavingsEntry[]) => Promise<boolean>;
}) {
  const amountRef = useRef<HTMLInputElement>(null);
  const [pickedDate, setPickedDate] = useState("");
  const date = pickedDate || defaultDate;
  const [filter, setFilter] = useState(allEntries);
  const monthPicker = (
    <DatePicker
      type="month"
      label="账本月份"
      hideLabel
      value={month}
      max={today.slice(0, 7)}
      onChange={onMonthChange}
    />
  );

  function focusEntry() {
    onNavigate("savings");
    requestAnimationFrame(() => amountRef.current?.focus());
  }

  function renderRecent(item: SavingsEntry) {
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
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 font-medium">{item.category}</span>
            <time
              className="shrink-0 text-xs text-muted-foreground"
              dateTime={item.date}
            >
              {item.date === today ? "今天" : item.date.slice(5)}
            </time>
            {item.note && (
              <span className="truncate text-xs text-muted-foreground">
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
      <div hidden={view !== "savings"} className="savings-entry-panel">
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
                entries.map(renderRecent)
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
      {view === "savings-settings" && (
        <div className="savings-grid savings-book">
          <div className="savings-settings">
            <LedgerTotals
              summary={summary}
              monthPicker={monthPicker}
              onOpenLedger={(kind) => {
                setFilter({ ...allEntries, kind });
                onNavigate("savings-ledger");
              }}
            />
            <SpendingCategories summary={summary} />
          </div>
          <div className="savings-settings">{settings}</div>
        </div>
      )}
      {view === "savings-ledger" && (
        <SavingsTable
          entries={entries}
          today={today}
          monthPicker={monthPicker}
          summary={summary}
          onDeleteMany={onDeleteMany}
          filter={filter}
          onFilter={setFilter}
          onEdit={onEdit}
          onDelete={onDelete}
          onAdd={(date) => {
            if (date) setPickedDate(date);
            focusEntry();
          }}
        />
      )}
    </>
  );
}
