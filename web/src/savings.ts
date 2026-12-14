import {
  SAVINGS_MAX_CENTS,
  type SavingsAsset,
  type SavingsEntry,
  type SavingsLoan,
  type SavingsState,
} from "../../shared/contracts.ts";

export const frequencies = [
  { value: "daily", label: "每天" },
  { value: "weekdays", label: "周一至周五" },
  { value: "monthly", label: "每月" },
] as const;

export function parseCents(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1] + (match[2] ?? "").padEnd(2, "0"));
  return cents <= SAVINGS_MAX_CENTS ? cents : null;
}

export function readAmountOptions(existing: number[], input: string) {
  const options = new Set(existing);
  for (const part of input.split(/[，、,\s]+/).filter(Boolean)) {
    const value = parseCents(part);
    if (!value) return null;
    options.add(value);
  }
  return options.size ? [...options] : null;
}

export function readAmount(value: string, allowZero = false) {
  const amountCents = parseCents(value);
  if (amountCents === null || (!allowZero && amountCents === 0)) {
    return {
      error: `请输入 ${allowZero ? "0" : "0.01"} 至 999,999,999.99 元，最多两位小数`,
    };
  }
  return { amountCents };
}

const yuanFormat = {
  style: "currency",
  currency: "CNY",
} as const;

export function moneyParts(cents: number, precision = 2) {
  const amount = cents / 100;
  const minimum = 10 ** -precision;
  const tiny = precision > 2 && amount > 0 && amount < minimum;
  return {
    value: tiny ? minimum : amount,
    prefix: tiny ? "<" : undefined,
    format: {
      ...yuanFormat,
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    },
  };
}

const yuan = new Intl.NumberFormat("zh-CN", yuanFormat);

export function money(cents: number) {
  return yuan.format(cents / 100);
}

export function shiftMonth(month: string, step: number) {
  const date = new Date(month + "-01");
  date.setUTCMonth(date.getUTCMonth() + step);
  return date.toISOString().slice(0, 7);
}

export function spendingSeries(
  month: string,
  expenses: SavingsState["monthlyExpenses"],
) {
  const totals = new Map(expenses.map((row) => [row.month, row.amountCents]));
  const months = [];
  for (
    let current = month;
    months.length < 12;
    current = shiftMonth(current, -1)
  ) {
    months.unshift({ month: current, amountCents: totals.get(current) ?? 0 });
    if (current === "0001-01") break;
  }
  return months;
}

export function daysInMonth(month: string) {
  const date = new Date(month + "-01");
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return date.getUTCDate();
}

export function paydayDate(month: string, payday: number) {
  const day = Math.min(payday, daysInMonth(month));
  return month + "-" + String(day).padStart(2, "0");
}

export function salaryRates(cents: number, days: number) {
  const daily = cents / days;
  return {
    daily,
    hourly: daily / 24,
    minute: daily / 1440,
    second: daily / 86400,
  };
}

export function secondsToday(now: number, today: string) {
  const elapsed = Math.floor(
    (now - Date.parse(today + "T00:00:00+08:00")) / 1000,
  );
  return Math.min(86400, Math.max(0, elapsed));
}

export function assetTotals(assets: SavingsAsset[]) {
  const totals = { fixed: 0, liquid: 0 };
  for (const asset of assets) totals[asset.kind] += asset.amountCents;
  return { ...totals, total: totals.fixed + totals.liquid };
}

export function loanDueLabel(day: number | null, month: string) {
  if (day === null) return "未设置还款日";
  const last = daysInMonth(month);
  return day > last
    ? `每月 ${day} 号还款（本月 ${last} 号）`
    : `每月 ${day} 号还款`;
}

export function summarizeLoans(loans: SavingsLoan[]) {
  let total = 0;
  let remaining = 0;
  let monthly = 0;
  const rows = loans.map((loan) => {
    const balance = loan.amountCents - loan.repaidCents;
    const due = Math.min(balance, loan.monthlyCents);
    total += loan.amountCents;
    remaining += balance;
    monthly += due;
    return { loan, balance, due };
  });
  return { total, remaining, monthly, rows };
}

export function summarizeMonth(
  { month, entries, salary }: SavingsState,
  today: string,
) {
  const current = month === today.slice(0, 7);
  const days = daysInMonth(month);
  const elapsedDays = current ? Number(today.slice(-2)) : days;
  type Category = SavingsEntry["category"];
  type CategoryTotal = { name: Category; amount: number; count: number };
  const expenses = new Map<Category, CategoryTotal>();
  const incomes = new Map<Category, CategoryTotal>();
  const ranked = (items: Map<Category, CategoryTotal>) =>
    [...items.values()].sort(
      (a, b) => b.amount - a.amount || b.count - a.count,
    );
  const totals = { fixed: 0, variable: 0, income: 0 };
  let todayExpense = 0;
  let paid = 0;
  const paydays = new Set<string>();
  for (const entry of entries) {
    const { amountCents, kind, category, date } = entry;
    totals[kind] += amountCents;
    const categories = kind === "income" ? incomes : expenses;
    const row = categories.get(category) ?? {
      name: category,
      amount: 0,
      count: 0,
    };
    row.amount += amountCents;
    row.count++;
    categories.set(category, row);
    if (kind !== "income" && date === today) todayExpense += amountCents;
    if (kind === "income" && category === "工资") {
      paid += amountCents;
      paydays.add(date);
    }
  }
  const expense = totals.fixed + totals.variable;
  return {
    ...totals,
    expense,
    todayExpense,
    balance: totals.income - expense,
    elapsedDays,
    average: Math.round(expense / elapsedDays),
    expenseCategories: ranked(expenses),
    incomeCategories: ranked(incomes),
    current,
    days,
    paid,
    paydays: [...paydays].sort(),
    // A changed salary setting must never rewrite a past month's income.
    salaryCents: paid || (current ? salary?.amountCents : 0) || 0,
  };
}

export type MonthSummary = ReturnType<typeof summarizeMonth>;

export type CategoryMetric = "amount" | "count";

export function categoryRanking(
  categories: MonthSummary["expenseCategories"],
  metric: CategoryMetric,
) {
  const total = categories.reduce((sum, row) => sum + row[metric], 0);
  return categories
    .map((row, colorIndex) => ({
      ...row,
      colorIndex,
      value: row[metric],
      fraction: row[metric] / total,
      share: expenseShare(row[metric], total),
    }))
    .sort((a, b) => b.value - a.value);
}

export type EntryFilter = {
  kind: "all" | "expense" | SavingsEntry["kind"];
  category: SavingsEntry["category"] | "all";
  query: string;
};

export const allEntries: EntryFilter = {
  kind: "all",
  category: "all",
  query: "",
};

export function matchesEntryFilter(
  entry: Omit<SavingsEntry, "id" | "version">,
  { kind, category, query }: EntryFilter,
) {
  if (
    kind === "expense"
      ? entry.kind === "income"
      : kind !== "all" && kind !== entry.kind
  )
    return false;
  if (category !== "all" && category !== entry.category) return false;
  const text = query.trim().toLowerCase();
  if (!text) return true;
  if (entry.category.includes(text) || entry.note.toLowerCase().includes(text))
    return true;
  const date = /^(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})日?$/.exec(text);
  if (date) {
    const [, year, month, day] = date;
    return (
      entry.date ===
      [
        year ?? entry.date.slice(0, 4),
        month.padStart(2, "0"),
        day.padStart(2, "0"),
      ].join("-")
    );
  }
  const amount = text.replace(/^[¥￥]/, "").trim();
  const grouped = /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(amount);
  return (
    parseCents(grouped ? amount.replaceAll(",", "") : amount) ===
    entry.amountCents
  );
}

export function expenseShare(amount: number, expense: number) {
  if (!expense) return "—";
  const percent = Math.round((amount * 1000) / expense) / 10;
  if (amount && !percent) return "<0.1%";
  if (amount < expense && percent === 100) return ">99.9%";
  return percent + "%";
}

export function groupByDay(entries: SavingsEntry[]) {
  const days = new Map<
    string,
    { entries: SavingsEntry[]; income: number; expense: number }
  >();
  for (const entry of entries) {
    const day = days.get(entry.date) ?? { entries: [], income: 0, expense: 0 };
    day.entries.push(entry);
    day[entry.kind === "income" ? "income" : "expense"] += entry.amountCents;
    days.set(entry.date, day);
  }
  return [...days];
}

const ledgerPageSize = 10;

export function ledgerPage(
  entries: SavingsEntry[],
  filter: EntryFilter,
  requestedPage: number,
) {
  const filtering =
    filter.kind !== "all" || filter.category !== "all" || !!filter.query.trim();
  const matches = filtering
    ? entries.filter((entry) => matchesEntryFilter(entry, filter))
    : entries;
  const count = matches.length;
  const pageCount = Math.max(1, Math.ceil(count / ledgerPageSize));
  const page = Math.min(requestedPage, pageCount);
  const start = (page - 1) * ledgerPageSize;
  const end = Math.min(start + ledgerPageSize, count);
  const days = groupByDay(matches);
  let income = 0;
  let expense = 0;
  let offset = 0;
  // 同一天可以跨页，只截取明细行，保留整天的小计。
  for (const [, day] of days) {
    income += day.income;
    expense += day.expense;
    const first = offset;
    offset += day.entries.length;
    day.entries = day.entries.slice(
      Math.max(0, start - first),
      Math.max(0, end - first),
    );
  }
  return {
    filtering,
    matches,
    count,
    page,
    pageCount,
    start,
    end,
    income,
    expense,
    days: days.filter(([, day]) => day.entries.length),
  };
}
