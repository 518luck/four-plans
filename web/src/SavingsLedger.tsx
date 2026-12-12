import { useState } from "react";
import {
  Banknote,
  BookOpen,
  Bus,
  ChevronRight,
  Clapperboard,
  Gift,
  HeartPulse,
  House,
  Package,
  ReceiptText,
  ShoppingBag,
  Store,
  UsersRound,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import type { SavingsEntry } from "../../shared/contracts";
import SelectField from "./SelectField";
import { dateLabel } from "./dateLabels";
import { groupByDay, money } from "./savings";

const icons: Partial<Record<SavingsEntry["category"], LucideIcon>> = {
  餐饮: Utensils,
  交通: Bus,
  购物: ShoppingBag,
  房租: House,
  水电: Zap,
  日用: Store,
  娱乐: Clapperboard,
  医疗: HeartPulse,
  学习: BookOpen,
  人情: UsersRound,
  红包: Gift,
};
const filters = [
  { value: "all", label: "全部收支" },
  { value: "fixed", label: "固定支出" },
  { value: "variable", label: "非固定支出" },
  { value: "income", label: "收入" },
] as const;

export default function SavingsLedger({
  entries,
  today,
  onAdd,
  onEdit,
}: {
  entries: SavingsEntry[];
  today: string;
  onAdd: () => void;
  onEdit: (item: SavingsEntry) => void;
}) {
  const [filter, setFilter] =
    useState<(typeof filters)[number]["value"]>("all");
  const days = groupByDay(
    entries.filter((e) => filter === "all" || e.kind === filter),
  );
  return (
    <Card size="sm" className="min-w-0">
      <CardHeader className="items-center">
        <CardTitle>
          <h2 className="savings-section-title">
            <ReceiptText aria-hidden="true" />
            收支明细
          </h2>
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
            <Empty className="px-1 py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ReceiptText />
                </EmptyMedia>
                <EmptyTitle>这个月还没有收支</EmptyTitle>
                <EmptyDescription>
                  记下第一笔，看看钱花到了哪里。
                </EmptyDescription>
              </EmptyHeader>
              <Button variant="outline" size="sm" onClick={onAdd}>
                记第一笔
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
              <div className="flex flex-wrap gap-x-3">
                {day.income > 0 && <span>收入 {money(day.income)}</span>}
                {day.expense > 0 && <span>支出 {money(day.expense)}</span>}
              </div>
            </div>
            {day.entries.map((item) => {
              const income = item.kind === "income";
              const Icon =
                icons[item.category] ?? (income ? Banknote : Package);
              return (
                <button
                  key={item.id}
                  className="savings-row"
                  type="button"
                  onClick={() => onEdit(item)}
                >
                  <span className="savings-icon" data-kind={item.kind}>
                    <Icon size={17} aria-hidden="true" />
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
