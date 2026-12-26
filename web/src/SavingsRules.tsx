import { useState } from "react";
import { ChevronRight, ChevronDown, Plus } from "lucide-react";
import SavingsAccountHeader from "./SavingsAccountHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import { FieldError } from "@/components/ui/field";
import type { SavingsRule, SavingsState } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import { frequencies, money, parseCents } from "./savings";

export function SavingsRules({
  rules,
  onOpen,
}: {
  rules: SavingsRule[];
  onOpen: (item?: SavingsRule) => void;
}) {
  return (
    <section>
      <SavingsAccountHeader
        kind="rules"
        empty={!rules.length}
        onAdd={() => onOpen()}
      />
      {rules.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">
            到期后在「记账」页确认，才会计入支出。
          </p>
          <div>
            {rules.map((rule) => (
              <button
                type="button"
                className="savings-row"
                key={rule.id}
                onClick={() => onOpen(rule)}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-medium wrap-anywhere">{rule.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {rule.name !== rule.category && rule.category + " · "}
                    {rule.frequency === "monthly"
                      ? "每月" + Number(rule.startDate.slice(-2)) + "日"
                      : frequencies.find((f) => f.value === rule.frequency)
                          ?.label}
                  </span>
                </span>
                <strong>
                  {rule.amountOptions.map((value) => money(value)).join("、")}
                </strong>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function PendingExpenses({
  state,
  onAdd,
  onSaved,
  onUnauthorized,
  onConflict,
}: {
  state: SavingsState;
  onAdd: () => void;
  onSaved: () => void;
  onUnauthorized: () => void;
  onConflict: () => void;
}) {
  const [draft, setDraft] = useState<
    Record<string, { checked: boolean; amount: string }>
  >({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const rules = new Map(state.rules.map((rule) => [rule.id, rule]));
  const rows = state.pending.map(({ ruleId, date }) => {
    const rule = rules.get(ruleId)!;
    const key = rule.version + ":" + date;
    const values = draft[key] ?? {
      checked: false,
      amount:
        rule.amountOptions.length === 1
          ? (rule.amountOptions[0] / 100).toFixed(2)
          : "",
    };
    return { key, rule, date, ...values };
  });
  const selected = rows.filter((row) => row.checked);
  function update(key: string, checked: boolean, amount: string) {
    setDraft((prev) => ({ ...prev, [key]: { checked, amount } }));
    setError("");
  }
  async function save() {
    if (saving || !selected.length) return;
    const items = selected.map(({ date, rule, amount }) => ({
      date,
      ruleId: rule.id,
      version: rule.version,
      amountCents: parseCents(amount),
    }));
    const invalid = items.findIndex((item) => !item.amountCents);
    if (invalid >= 0) {
      const row = selected[invalid];
      setError(
        `请填写 ${row.date}「${row.rule.name}」的实际金额，最多两位小数且大于零`,
      );
      return;
    }
    setSaving(true);
    setError("");
    try {
      await request<void>("/api/savings/pending", {
        method: "POST",
        body: jsonBody({ month: state.month, items }),
      });
      setDraft((prev) => {
        const next = { ...prev };
        for (const row of selected) delete next[row.key];
        return next;
      });
      onSaved();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401)
        return onUnauthorized();
      if (cause instanceof ApiError && cause.status === 409) onConflict();
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="savings-pending">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="savings-section-title">
          待记支出{" "}
          <span className="text-xs text-muted-foreground">
            {rows.length} 笔
          </span>
        </h2>
        <Button size="sm" variant="ghost" disabled={saving} onClick={onAdd}>
          <Plus data-icon="inline-start" />
          添加固定开支
        </Button>
      </header>
      {!rows.length && (
        <p className="text-muted-foreground">
          {state.rules.length
            ? "所选月份暂无待记支出。"
            : "添加房租、通勤等固定开支，到期后在这里勾选入账。"}
        </p>
      )}
      {rows.length > 0 && (
        <div
          className="savings-scroll flex flex-col gap-3 p-1"
          data-scroll-area="pending"
        >
          {rows.map(({ key, rule, date, amount, checked }) => (
            <div className="flex items-center gap-3" key={key}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <Checkbox
                  checked={checked}
                  disabled={saving}
                  onCheckedChange={(value) => update(key, value, amount)}
                />
                <span className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                  <span className="font-medium">{rule.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {date.slice(5)}
                    {rule.name !== rule.category && " · " + rule.category}
                  </span>
                </span>
              </label>
              <InputGroup className="w-36">
                <InputGroupInput
                  className="text-right"
                  inputMode="decimal"
                  placeholder="选择或输入"
                  disabled={saving}
                  aria-label={date + rule.name + "实际金额（元）"}
                  value={amount}
                  onChange={(e) => update(key, checked, e.target.value)}
                />
                <InputGroupAddon align="inline-end">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <InputGroupButton
                          size="icon-xs"
                          disabled={saving}
                          aria-label={date + rule.name + "选择常用金额"}
                        />
                      }
                    >
                      <ChevronDown />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuGroup>
                        {rule.amountOptions.map((value) => (
                          <DropdownMenuItem
                            key={value}
                            onClick={() =>
                              update(key, checked, (value / 100).toFixed(2))
                            }
                          >
                            {money(value)}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </InputGroupAddon>
              </InputGroup>
            </div>
          ))}
        </div>
      )}
      {error && <FieldError>{error}</FieldError>}
      {rows.length > 0 && (
        <Button
          size="sm"
          className="self-end"
          disabled={saving || !selected.length}
          onClick={save}
        >
          {saving
            ? "入账中…"
            : selected.length
              ? `确认入账（${selected.length}）`
              : "确认入账"}
        </Button>
      )}
    </section>
  );
}
