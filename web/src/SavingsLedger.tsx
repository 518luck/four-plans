import { useRef, useState } from "react";
import { ChevronRight, Plus, ReceiptText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import type { SavingsEntry } from "../../shared/contracts";
import SavingsQuickEntry, { CategoryIcon } from "./SavingsQuickEntry";
import SelectField from "./SelectField";
import { dateLabel } from "./dateLabels";
import { groupByDay, money } from "./savings";

const filters = [
  { value: "all", label: "全部收支" },
  { value: "fixed", label: "固定支出" },
  { value: "variable", label: "非固定支出" },
  { value: "income", label: "收入" },
] as const;

export default function SavingsLedger({
  entries,
  today,
  defaultDate,
  onSaved,
  onUnauthorized,
  onEdit,
}: {
  entries: SavingsEntry[];
  today: string;
  defaultDate: string;
  onSaved: (month: string) => void;
  onUnauthorized: () => void;
  onEdit: (item: SavingsEntry) => void;
}) {
  const amountRef = useRef<HTMLInputElement>(null);
  const [pickedDate, setPickedDate] = useState("");
  const date = pickedDate || defaultDate;
  const [filter, setFilter] =
    useState<(typeof filters)[number]["value"]>("all");
  const visible = entries.filter((e) => filter === "all" || e.kind === filter);
  const days = groupByDay(visible);
  function focusEntry() {
    amountRef.current?.focus();
  }

  return (
    <Card size="sm" className="savings-ledger min-w-0">
      <CardHeader className="items-center">
        <CardTitle className="flex items-center gap-2">
          <h2>
            <button
              type="button"
              className="savings-section-title"
              onClick={focusEntry}
              title="点击输入金额"
            >
              <ReceiptText aria-hidden="true" />
              收支明细
            </button>
          </h2>
          <span role="status" className="savings-income text-xs">
            {visible.length > 0 && `已记 ${visible.length} 笔`}
          </span>
        </CardTitle>
        <CardAction>
          <SelectField
            aria-label="筛选收支"
            items={filters}
            value={filter}
            size="sm"
            onValueChange={setFilter}
          />
        </CardAction>
      </CardHeader>
      <CardContent>
        <SavingsQuickEntry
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
        {days.length === 0 &&
          (entries.length ? (
            <Empty className="px-1 py-6">
              <EmptyHeader>
                <EmptyDescription>没有符合筛选条件的记录</EmptyDescription>
              </EmptyHeader>
              <Button
                size="sm"
                variant="outline"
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
            {day.entries.map((item) => {
              const income = item.kind === "income";
              return (
                <button
                  key={item.id}
                  className="savings-row"
                  type="button"
                  onClick={() => onEdit(item)}
                >
                  <span className="savings-icon" data-kind={item.kind}>
                    <CategoryIcon category={item.category} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{item.category}</span>
                      {!income && (
                        <Badge variant="outline">
                          {item.kind === "fixed" ? "固定" : "非固定"}
                        </Badge>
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
                  <ChevronRight size={15} aria-hidden="true" />
                  <span className="sr-only">编辑</span>
                </button>
              );
            })}
          </section>
        ))}
      </CardContent>
    </Card>
  );
}
