import { useRef, useState, type ReactNode } from "react";
import { History, Plus, Trash2 } from "lucide-react";
import { TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import type { SavingsEntry } from "../../shared/contracts";
import SavingsQuickEntry, { CategoryIcon } from "./SavingsQuickEntry";
import Modal from "./Modal";
import SelectField from "./SelectField";
import { dateLabel } from "./dateLabels";
import { groupByDay, money } from "./savings";

const filters = [
  { value: "all", label: "全部收支" },
  { value: "fixed", label: "周期支出" },
  { value: "variable", label: "普通支出" },
  { value: "income", label: "收入" },
] as const;

export default function SavingsLedger({
  pending,
  chart,
  overview,
  settings,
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
  settings: ReactNode;
  onStartEntry: () => void;
  entries: SavingsEntry[];
  today: string;
  defaultDate: string;
  onSaved: (month: string) => void;
  onUnauthorized: () => void;
  onEdit: (item: SavingsEntry) => void;
  onDelete: (item: SavingsEntry) => void;
}) {
  const [showRecent, setShowRecent] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const [pickedDate, setPickedDate] = useState("");
  const date = pickedDate || defaultDate;
  const [filter, setFilter] =
    useState<(typeof filters)[number]["value"]>("all");
  const visible = entries.filter((e) => filter === "all" || e.kind === filter);
  const days = groupByDay(visible);
  function focusEntry() {
    onStartEntry();
    requestAnimationFrame(() => amountRef.current?.focus());
  }

  function renderEntry(item: SavingsEntry, recent: boolean) {
    const income = item.kind === "income";
    return (
      <div key={item.id} className="flex items-center gap-1">
        <button
          className="savings-row min-w-0 flex-1"
          type="button"
          onClick={() => {
            setShowRecent(false);
            onEdit(item);
          }}
        >
          <span className="savings-icon" data-kind={item.kind}>
            <CategoryIcon category={item.category} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{item.category}</span>
              {recent ? (
                <time
                  className="text-xs text-muted-foreground"
                  dateTime={item.date}
                >
                  {item.date === today ? "今天" : item.date.slice(5)}
                </time>
              ) : (
                !income && (
                  <span className="text-xs text-muted-foreground">
                    {item.kind === "fixed" ? "周期" : "普通"}
                  </span>
                )
              )}
            </span>
            {item.note && (
              <span className="text-xs text-muted-foreground wrap-anywhere">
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
          onClick={() => {
            setShowRecent(false);
            onDelete(item);
          }}
        >
          <Trash2 />
        </Button>
      </div>
    );
  }

  return (
    <>
      <TabsContent value="entry" keepMounted className="savings-entry-panel">
        <div className="savings-grid savings-dashboard">
          <div className="savings-ledger min-w-0">
            <SavingsQuickEntry
              recent={
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowRecent(true)}
                >
                  <History data-icon="inline-start" />
                  最近记录
                </Button>
              }
              amountRef={amountRef}
              date={date}
              today={today}
              onDateChange={setPickedDate}
              onUnauthorized={onUnauthorized}
              onSaved={(kind) => {
                if (filter !== "all" && filter !== kind) setFilter("all");
                setPickedDate("");
                onSaved(date.slice(0, 7));
              }}
            />
          </div>
          {pending}
          {chart}
          <div className="savings-summary min-w-0">{overview}</div>
        </div>
      </TabsContent>
      {showRecent && (
        <Modal title="最近记录" onClose={() => setShowRecent(false)}>
          <div className="savings-recent overflow-y-auto p-4 text-sm">
            {entries.length ? (
              entries.map((item) => renderEntry(item, true))
            ) : (
              <p className="text-muted-foreground">所选月份暂无收支记录。</p>
            )}
          </div>
        </Modal>
      )}
      <TabsContent value="settings">
        <div className="savings-grid">
          <section className="savings-details">
            <header className="flex items-center justify-between gap-2">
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
                  {visible.length > 0 && `已记 ${visible.length} 笔`}
                </span>
              </div>
              <SelectField
                aria-label="筛选收支"
                items={filters}
                value={filter}
                size="sm"
                className="w-fit"
                onValueChange={setFilter}
              />
            </header>
            {days.length === 0 &&
              (entries.length ? (
                <Empty className="px-1 py-6">
                  <EmptyHeader>
                    <EmptyDescription>没有符合筛选条件的记录</EmptyDescription>
                  </EmptyHeader>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setFilter("all")}
                  >
                    查看全部
                  </Button>
                </Empty>
              ) : (
                <Empty className="p-0">
                  <Button
                    variant="ghost"
                    className="savings-first w-full"
                    onClick={focusEntry}
                  >
                    这个月还没有记录，点此记第一笔
                  </Button>
                </Empty>
              ))}
            {days.map(([date, day]) => (
              <section key={date} aria-label={date}>
                <div className="savings-day">
                  <h3>
                    {date === today && "今天 · "}
                    {dateLabel(date, true)}
                  </h3>
                  <div className="ml-auto flex flex-wrap gap-x-3">
                    {day.income > 0 && <span>收入 {money(day.income)}</span>}
                    {day.expense > 0 && <span>支出 {money(day.expense)}</span>}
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
          <div className="savings-summary min-w-0">{settings}</div>
        </div>
      </TabsContent>
    </>
  );
}
