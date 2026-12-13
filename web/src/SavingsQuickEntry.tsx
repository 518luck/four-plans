import {
  useState,
  type FormEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  BookOpen,
  BriefcaseBusiness,
  Bus,
  ChartNoAxesCombined,
  Clapperboard,
  Coins,
  CornerDownLeft,
  Gift,
  HeartPulse,
  House,
  Package,
  PencilLine,
  ShoppingBag,
  Store,
  UsersRound,
  Utensils,
  Wallet,
  Zap,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  SAVINGS_NOTE_LIMIT,
  type SavingsEntry,
} from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import DatePicker from "./DatePicker";
import { readAmount } from "./savings";

type Category = SavingsEntry["category"];

const icons = {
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
  其他支出: Package,
  工资: Banknote,
  奖金: Coins,
  兼职: BriefcaseBusiness,
  理财: ChartNoAxesCombined,
  红包: Gift,
  其他收入: Wallet,
};

export function CategoryIcon({ category }: { category: Category }) {
  const Icon = icons[category];
  return <Icon aria-hidden="true" />;
}

export default function SavingsQuickEntry({
  amountRef,
  date,
  today,
  onDateChange,
  onSaved,
  onUnauthorized,
}: {
  amountRef: RefObject<HTMLInputElement | null>;
  date: string;
  today: string;
  onDateChange: (date: string) => void;
  onSaved: (kind: SavingsEntry["kind"]) => void;
  onUnauthorized: () => void;
}) {
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState<SavingsEntry["kind"]>("variable");
  const income = kind === "income";
  const [category, setCategory] = useState<Category>("餐饮");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [amountError, setAmountError] = useState("");
  const [error, setError] = useState("");
  const categories = income ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const keyboard = window.matchMedia(
    "(hover: hover) and (pointer: fine)",
  ).matches;

  // Pointer users can pick a category and type immediately. Arrow keys stay in the group.
  function focusAmount(event: MouseEvent) {
    if (event.detail > 0) amountRef.current?.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const result = readAmount(amount);
    if (result.error) {
      setAmountError(result.error);
      amountRef.current?.focus();
      return;
    }

    setError("");
    setSaving(true);
    try {
      await request<void>("/api/savings/entries", {
        method: "POST",
        body: jsonBody({
          amountCents: result.amountCents,
          kind,
          category,
          date,
          note,
        }),
      });
      setAmount("");
      setNote("");
      setKind("variable");
      setCategory("餐饮");
      onSaved(kind);
      if (keyboard) requestAnimationFrame(() => amountRef.current?.focus());
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401)
        return onUnauthorized();
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      aria-label="快速记账"
      className="savings-quick"
      data-income={income}
      onSubmit={submit}
    >
      <fieldset disabled={saving}>
        <FieldGroup className="gap-3">
          <Field orientation="horizontal" className="justify-between">
            <ToggleGroup
              aria-label="收支类型"
              className="savings-direction"
              spacing={1}
              disabled={saving}
              value={[income ? "income" : "expense"]}
              onValueChange={([value]) => {
                if (!value) return;
                setKind(value === "income" ? "income" : "variable");
                setCategory(value === "income" ? "工资" : "餐饮");
              }}
            >
              <ToggleGroupItem value="expense" onClick={focusAmount}>
                <ArrowUpRight data-icon="inline-start" />
                支出
              </ToggleGroupItem>
              <ToggleGroupItem value="income" onClick={focusAmount}>
                <ArrowDownLeft data-icon="inline-start" />
                收入
              </ToggleGroupItem>
            </ToggleGroup>
            <DatePicker
              label={category === "工资" ? "实际发薪日" : "日期"}
              value={date}
              max={today}
              hideLabel
              onChange={onDateChange}
              disabled={saving}
            />
          </Field>
          <Field data-invalid={!!amountError} className="gap-1.5">
            <InputGroup className="savings-amount">
              <InputGroupInput
                ref={amountRef}
                autoFocus={keyboard}
                aria-label="金额（元）"
                value={amount}
                placeholder="0.00"
                autoComplete="off"
                inputMode="decimal"
                enterKeyHint="done"
                aria-required="true"
                aria-invalid={!!amountError}
                aria-describedby={
                  amountError ? "savings-amount-error" : undefined
                }
                onChange={(event) => {
                  setAmount(event.target.value);
                  setAmountError("");
                }}
              />
              <InputGroupAddon aria-hidden="true">¥</InputGroupAddon>
              <InputGroupAddon align="inline-end">
                <Button
                  type="submit"
                  size="lg"
                  disabled={saving}
                  title="回车保存"
                >
                  {saving ? "保存中…" : "记一笔"}
                  <CornerDownLeft aria-hidden="true" data-icon="inline-end" />
                </Button>
              </InputGroupAddon>
            </InputGroup>
            {amountError && (
              <FieldError id="savings-amount-error">{amountError}</FieldError>
            )}
          </Field>
          <ToggleGroup
            aria-label="分类"
            className="savings-categories"
            disabled={saving}
            value={[category]}
            onValueChange={([value]) => {
              const next = categories.find((name) => name === value);
              if (next) setCategory(next);
            }}
          >
            {categories.map((name) => (
              <ToggleGroupItem
                key={name}
                value={name}
                aria-label={name}
                onClick={focusAmount}
              >
                <CategoryIcon category={name} />
                {name.startsWith("其他") ? "其他" : name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Field orientation="horizontal">
            <InputGroup className="flex-1">
              <InputGroupInput
                aria-label="备注（选填）"
                placeholder={income ? "收入来源（选填）" : "备注（选填）"}
                maxLength={SAVINGS_NOTE_LIMIT}
                value={note}
                enterKeyHint="done"
                onChange={(event) => setNote(event.target.value)}
              />
              <InputGroupAddon>
                <PencilLine aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
            {!income && (
              <FieldLabel className="min-w-max max-w-max cursor-pointer py-2">
                <Checkbox
                  checked={kind === "fixed"}
                  onCheckedChange={(fixed) =>
                    setKind(fixed ? "fixed" : "variable")
                  }
                  disabled={saving}
                />
                固定支出
              </FieldLabel>
            )}
          </Field>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </FieldGroup>
      </fieldset>
    </form>
  );
}
