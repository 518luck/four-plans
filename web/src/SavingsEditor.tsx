import { useState, type FormEvent } from "react";
import { Trash2, Plus, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  SAVINGS_NAME_LIMIT,
  SAVINGS_NOTE_LIMIT,
  type SavingsAsset,
  type SavingsEntry,
  type SavingsLoan,
  type SavingsSalary,
  type SavingsRule,
} from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import { useCreateRecord } from "./useCreateRecord";
import ConfirmDialog from "./ConfirmDialog";
import DatePicker from "./DatePicker";
import Modal from "./Modal";
import SelectField from "./SelectField";
import { money, readAmount, readAmountOptions, frequencies } from "./savings";

export type SavingsEditorTarget =
  | { type: "entries"; item: SavingsEntry; remove?: boolean }
  | { type: "entries"; item?: undefined; date: string; salaryCents: number }
  | { type: "rules"; item?: SavingsRule }
  | { type: "assets"; item?: SavingsAsset }
  | { type: "loans"; item?: SavingsLoan }
  | { type: "salary"; item?: SavingsSalary };

const expenseOptions = EXPENSE_CATEGORIES.map((value) => ({
  value,
  label: value,
}));
const incomeOptions = INCOME_CATEGORIES.map((value) => ({
  value,
  label: value,
}));

export default function SavingsEditor({
  target,
  today,
  onClose,
  onSaved,
  onConflict,
  onReload,
  onUnauthorized,
}: {
  target: SavingsEditorTarget;
  today: string;
  onClose: () => void;
  onSaved: (message: string, month?: string) => void;
  onConflict: () => void;
  onReload?: () => void;
  onUnauthorized: () => void;
}) {
  const { type, item } = target;
  const create = useCreateRecord();
  const preset = target.type === "entries" && !target.item ? target : undefined;
  const entry = type === "entries" ? item : undefined;
  const asset = type === "assets" ? item : undefined;
  const loan = type === "loans" ? item : undefined;
  const rule = type === "rules" ? item : undefined;
  const [frequency, setFrequency] = useState<SavingsRule["frequency"]>(
    rule?.frequency ?? "daily",
  );
  const [options, setOptions] = useState(rule?.amountOptions ?? []);
  const initial =
    type === "rules"
      ? undefined
      : (item?.amountCents ?? (preset?.salaryCents || undefined));
  const [amount, setAmount] = useState(
    initial === undefined ? "" : (initial / 100).toFixed(2),
  );
  const [date, setDate] = useState(
    rule?.startDate ??
      entry?.date ??
      preset?.date ??
      (type === "rules" ? today : ""),
  );
  const [income, setIncome] = useState(
    Boolean(preset || entry?.kind === "income"),
  );
  const [fixed, setFixed] = useState(asset?.kind === "fixed");
  const [category, setCategory] = useState<SavingsEntry["category"]>(
    rule?.category ?? entry?.category ?? (preset ? "工资" : "餐饮"),
  );
  const [note, setNote] = useState(
    rule && rule.name !== rule.category ? rule.name : (entry?.note ?? ""),
  );
  const [name, setName] = useState(asset?.name ?? loan?.name ?? "");
  const [monthly, setMonthly] = useState(
    loan ? (loan.monthlyCents / 100).toFixed(2) : "",
  );
  const [dueDay, setDueDay] = useState(String(loan?.dueDay ?? ""));
  const [repaid, setRepaid] = useState(
    loan ? (loan.repaidCents / 100).toFixed(2) : "",
  );
  const [payday, setPayday] = useState(
    type === "salary" && item ? String(item.payday) : "",
  );
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [amountError, setAmountError] = useState("");
  const label = {
    salary: "工资设置",
    assets: "存款",
    loans: "贷款",
    entries: "收支",
    rules: "固定开支",
  }[type];
  const amountLabel = {
    salary: "到手月薪",
    assets: "当前余额",
    loans: "应还总额",
    rules: "常用金额",
    entries: "金额",
  }[type];
  const title =
    type === "salary"
      ? label
      : item
        ? "编辑" + label
        : preset
          ? "记录工资"
          : "添加" + label;
  const path =
    "/api/savings/" + type + (item && "id" in item ? "/" + item.id : "");

  function addOptions() {
    const result = readAmountOptions(options, amount);
    if (!result) return setAmountError("请输入大于零的金额，最多两位小数");
    setOptions(result);
    setAmount("");
    setAmountError("");
  }

  async function submit(remove: boolean) {
    if (saving) return;
    const { amountCents, error } = readAmount(amount, type === "assets");
    const amountOptions =
      type === "rules" ? readAmountOptions(options, amount) : undefined;
    if (!remove && type === "rules" && !amountOptions) {
      setAmountError("请添加有效金额，最多两位小数且大于零");
      return;
    }
    if (!remove && type !== "rules" && error) {
      setAmountError(error);
      return;
    }
    let loanFields;
    if (!remove && type === "loans") {
      const payment = readAmount(monthly);
      const paid = readAmount(repaid.trim() || "0", true);
      if (payment.amountCents === undefined)
        return setError("每月应还金额无效，" + payment.error);
      if (paid.amountCents === undefined)
        return setError("累计已还金额无效，" + paid.error);
      if (amountCents && payment.amountCents > amountCents)
        return setError("每月应还不能超过应还总额");
      if (amountCents && paid.amountCents > amountCents)
        return setError("累计已还不能超过应还总额");
      loanFields = {
        name,
        monthlyCents: payment.amountCents,
        dueDay: Number(dueDay),
        repaidCents: paid.amountCents,
      };
    }
    setError("");
    setSaving(true);
    try {
      const fields = {
        salary: { payday: Number(payday) },
        rules: {
          name: note.trim() || category,
          frequency,
          startDate: date,
          category,
          amountOptions,
        },
        assets: { name, kind: fixed ? "fixed" : "liquid" },
        loans: loanFields,
        entries: {
          category,
          note,
          date,
          kind: income
            ? "income"
            : entry?.kind === "fixed"
              ? "fixed"
              : "variable",
        },
      }[type];
      const body = {
        version: item?.version,
        ...(!remove && fields),
        ...(!remove && type !== "rules" && { amountCents }),
      };
      if (preset) await create(path, body);
      else
        await request<void>(path, {
          method: remove ? "DELETE" : item ? "PUT" : "POST",
          body: jsonBody(body),
        });
      onSaved(
        remove ? `已删除${label}` : `${label}已保存`,
        !remove && type === "entries" ? date.slice(0, 7) : undefined,
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401)
        return onUnauthorized();
      const conflict = cause instanceof ApiError && cause.status === 409;
      if (conflict) onConflict();
      setError(
        conflict && preset
          ? "上次提交已入账，请先核对。再次提交将另记一笔。"
          : (cause as Error).message,
      );
      setSaving(false);
      setConfirm(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submit(false);
  }

  const removeEntry = target.type === "entries" && target.item && target.remove;
  const deleteDialog = item && (
    <ConfirmDialog
      title={removeEntry && error ? error : `删除${label}？`}
      description={
        type === "salary"
          ? "删除设置后，已记录的工资仍会保留。"
          : type === "rules"
            ? `删除「${rule?.name}」后，待记项目会移除，已入账的收支保留。`
            : `${type === "entries" ? item.date + " " + item.category : item.name} · ${money(item.amountCents)}，删除后无法恢复。`
      }
      action="确认删除"
      busy={saving}
      onCancel={removeEntry ? onClose : () => setConfirm(false)}
      onConfirm={() => submit(true)}
    />
  );
  if (removeEntry) return deleteDialog;
  const categoryField = (
    <Field>
      <FieldLabel htmlFor="savings-category">分类</FieldLabel>
      <SelectField<SavingsEntry["category"]>
        id="savings-category"
        items={income ? incomeOptions : expenseOptions}
        value={category}
        onValueChange={setCategory}
        disabled={saving}
      />
    </Field>
  );

  return (
    <Modal
      title={title}
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form className="editor-form savings-editor" onSubmit={handleSubmit}>
        <fieldset disabled={saving}>
          <FieldGroup className="gap-4">
            {type === "entries" && (
              <ToggleGroup
                variant="outline"
                spacing={0}
                className="w-full"
                aria-label="收支类型"
                value={[income ? "income" : "expense"]}
                onValueChange={([value]) => {
                  if (!value) return;
                  setIncome(value === "income");
                  setCategory(value === "income" ? "工资" : "餐饮");
                }}
              >
                <ToggleGroupItem className="flex-1" value="expense">
                  支出
                </ToggleGroupItem>
                <ToggleGroupItem className="flex-1" value="income">
                  收入
                </ToggleGroupItem>
              </ToggleGroup>
            )}
            {type === "rules" && categoryField}
            {(type === "assets" || type === "loans") && (
              <Field>
                <FieldLabel htmlFor="savings-name">
                  {type === "loans" ? "贷款平台" : "存款名称"}
                </FieldLabel>
                <Input
                  id="savings-name"
                  data-autofocus
                  value={name}
                  placeholder={
                    type === "loans" ? "平台或银行名称" : "工行定期、日常账户等"
                  }
                  maxLength={SAVINGS_NAME_LIMIT}
                  required
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            )}
            <Field data-invalid={!!amountError}>
              <FieldLabel htmlFor="savings-amount">
                {amountLabel}（元）
              </FieldLabel>
              <div className="flex gap-2">
                <Input
                  id="savings-amount"
                  data-autofocus={
                    (type !== "assets" && type !== "loans") || undefined
                  }
                  value={amount}
                  placeholder={type === "rules" ? "例如 10、15、20" : "0.00"}
                  autoComplete="off"
                  inputMode="decimal"
                  required={type !== "rules"}
                  onKeyDown={(event) => {
                    if (
                      type === "rules" &&
                      event.key === "Enter" &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      addOptions();
                    }
                  }}
                  aria-invalid={!!amountError}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setAmountError("");
                  }}
                />
                {type === "rules" && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!amount.trim() || saving}
                    onClick={addOptions}
                  >
                    <Plus data-icon="inline-start" />
                    添加
                  </Button>
                )}
              </div>
              {type === "rules" && (
                <>
                  {options.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {options.map((value) => (
                        <Badge
                          key={value}
                          variant="outline"
                          className="h-7 border-primary/30 bg-primary/10 pr-0.5 pl-2.5 text-sm tabular-nums"
                        >
                          {money(value)}
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            className="rounded-full hover:text-destructive"
                            aria-label={"移除" + money(value)}
                            onClick={() =>
                              setOptions(
                                options.filter((option) => option !== value),
                              )
                            }
                          >
                            <X />
                          </Button>
                        </Badge>
                      ))}
                    </div>
                  )}
                  <FieldDescription>
                    可逐个添加，也可用逗号分隔。记账时可以选择或手动输入。
                  </FieldDescription>
                </>
              )}
              {amountError && <FieldError>{amountError}</FieldError>}
              {type === "loans" && (
                <FieldDescription>
                  填写平台账单上的全部应还金额，含本金、利息和费用。
                </FieldDescription>
              )}
            </Field>
            {type === "loans" && (
              <>
                <FieldGroup className="grid grid-cols-2 gap-3 max-[370px]:grid-cols-1">
                  <Field>
                    <FieldLabel htmlFor="loan-monthly">
                      每月应还（元）
                    </FieldLabel>
                    <Input
                      id="loan-monthly"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={monthly}
                      required
                      onChange={(e) => setMonthly(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="loan-due-day">
                      每月还款日（号）
                    </FieldLabel>
                    <Input
                      id="loan-due-day"
                      type="number"
                      min={1}
                      max={31}
                      inputMode="numeric"
                      placeholder="1–31"
                      required
                      value={dueDay}
                      onChange={(e) => setDueDay(e.target.value)}
                    />
                  </Field>
                </FieldGroup>
                <FieldDescription>
                  当月没有这一天时，按月末还款。
                </FieldDescription>
                <Field>
                  <FieldLabel htmlFor="loan-repaid">
                    累计已还（元，选填）
                  </FieldLabel>
                  <Input
                    id="loan-repaid"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={repaid}
                    onChange={(e) => setRepaid(e.target.value)}
                  />
                  <FieldDescription>
                    还款后手动更新累计已还，收支明细需单独记账。
                  </FieldDescription>
                </Field>
              </>
            )}
            {type === "rules" && (
              <>
                <Field>
                  <FieldLabel htmlFor="rule-frequency">重复频率</FieldLabel>
                  <SelectField
                    id="rule-frequency"
                    items={frequencies}
                    value={frequency}
                    onValueChange={setFrequency}
                    disabled={saving}
                  />
                  {frequency === "monthly" && (
                    <FieldDescription>
                      每月按开始日期的日号列出，遇到短月取月末。
                    </FieldDescription>
                  )}
                </Field>
                <DatePicker
                  label="开始日期"
                  value={date}
                  onChange={setDate}
                  disabled={saving}
                />
              </>
            )}
            {type === "entries" && (
              <FieldGroup className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-3 max-[370px]:grid-cols-1">
                {categoryField}
                <DatePicker
                  label={income && category === "工资" ? "实际发薪日" : "日期"}
                  value={date}
                  max={today}
                  onChange={setDate}
                  disabled={saving}
                />
              </FieldGroup>
            )}
            {type === "assets" && (
              <ToggleGroup
                variant="outline"
                spacing={0}
                className="w-full"
                aria-label="存款类型"
                value={[fixed ? "fixed" : "flexible"]}
                onValueChange={([value]) => {
                  if (value) setFixed(value === "fixed");
                }}
              >
                <ToggleGroupItem className="flex-1" value="flexible">
                  灵活存款
                </ToggleGroupItem>
                <ToggleGroupItem className="flex-1" value="fixed">
                  固定积蓄
                </ToggleGroupItem>
              </ToggleGroup>
            )}
            {(type === "entries" || type === "rules") && (
              <Field>
                <FieldLabel htmlFor="savings-note">备注（选填）</FieldLabel>
                <Input
                  id="savings-note"
                  value={note}
                  maxLength={
                    type === "rules" ? SAVINGS_NAME_LIMIT : SAVINGS_NOTE_LIMIT
                  }
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    type === "rules"
                      ? "例如午餐、晚餐，留空使用分类"
                      : income
                        ? "写下收入来源"
                        : "店名、用途等"
                  }
                />
              </Field>
            )}
            {type === "assets" && (
              <FieldDescription>
                只记录当前余额，收支明细不会自动改变这笔存款。
              </FieldDescription>
            )}
            {type === "salary" && (
              <Field>
                <FieldLabel htmlFor="savings-payday">
                  每月发薪日（号）
                </FieldLabel>
                <Input
                  id="savings-payday"
                  type="number"
                  min={1}
                  max={31}
                  inputMode="numeric"
                  placeholder="1–31"
                  required
                  value={payday}
                  onChange={(e) => setPayday(e.target.value)}
                />
                <FieldDescription>
                  当月没有这一天时，按月末计算。设置仅用于估算，实际到账后再记一笔工资。
                </FieldDescription>
              </Field>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>
                  {error}
                  {onReload && (
                    <Button type="button" variant="link" onClick={onReload}>
                      放弃修改并载入最新记录
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </fieldset>
        <footer className="modal-footer">
          {item && !entry && (
            <Button
              className="mr-auto"
              variant="destructive"
              type="button"
              disabled={saving}
              onClick={() => setConfirm(true)}
            >
              <Trash2 data-icon="inline-start" />
              删除
            </Button>
          )}
          <Button
            variant="outline"
            type="button"
            disabled={saving}
            onClick={onClose}
          >
            取消
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </footer>
      </form>
      {confirm && deleteDialog}
    </Modal>
  );
}
