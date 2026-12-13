import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { FieldError } from "@/components/ui/field";
import type { SavingsRule, SavingsState } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import { frequencies, money, parseCents } from "./savings";

function estimate(rule: SavingsRule) {
  return (
    money(rule.amountCents) + (rule.maxCents ? "～" + money(rule.maxCents) : "")
  );
}

export function SavingsRules({
  rules,
  onOpen,
}: {
  rules: SavingsRule[];
  onOpen: (item?: SavingsRule) => void;
}) {
  return (
    <section>
      <header className="flex items-center justify-between gap-2">
        <h2 className="savings-section-title">周期支出</h2>
        <Button variant="ghost" size="sm" onClick={() => onOpen()}>
          <Plus data-icon="inline-start" />
          添加周期支出
        </Button>
      </header>
      <p className="text-secondary-foreground">
        到期后在「记账」页勾选并核对金额，确认后才计入支出。
      </p>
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
              {rule.category} ·{" "}
              {rule.frequency === "monthly"
                ? "每月" + Number(rule.startDate.slice(-2)) + "日"
                : frequencies.find((f) => f.value === rule.frequency)?.label}
            </span>
          </span>
          <strong>{estimate(rule)}</strong>
          <ChevronRight size={15} />
        </button>
      ))}
    </section>
  );
}

export function PendingExpenses({
  state,
  onSaved,
  onUnauthorized,
  onConflict,
}: {
  state: SavingsState;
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
      amount: rule.maxCents ? "" : (rule.amountCents / 100).toFixed(2),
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
  if (!rows.length) return null;
  return (
    <section className="mt-6 flex flex-col gap-3 border-t pt-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="savings-section-title">
          待记支出{" "}
          <span className="text-xs text-muted-foreground">
            {rows.length} 笔
          </span>
        </h2>
        <Button size="sm" disabled={saving || !selected.length} onClick={save}>
          {saving
            ? "入账中…"
            : selected.length
              ? `确认入账（${selected.length}）`
              : "确认入账"}
        </Button>
      </header>
      {error && <FieldError>{error}</FieldError>}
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
                {date.slice(5)} · {rule.category} · {estimate(rule)}
              </span>
            </span>
          </label>
          <Input
            className="w-28 text-right"
            inputMode="decimal"
            placeholder="实际金额"
            disabled={saving}
            aria-label={date + rule.name + "实际金额（元）"}
            value={amount}
            onChange={(e) => update(key, checked, e.target.value)}
          />
        </div>
      ))}
    </section>
  );
}
