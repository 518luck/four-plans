import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assetTotals,
  categoryRanking,
  allEntries,
  expenseShare,
  daysInMonth,
  groupByDay,
  ledgerPage,
  loanDueLabel,
  matchesEntryFilter,
  money,
  moneyParts,
  parseCents,
  paydayDate,
  readAmount,
  readAmountOptions,
  salaryRates,
  secondsToday,
  shiftMonth,
  spendingSeries,
  summarizeLoans,
  summarizeMonth,
} from "../src/savings.ts";

test("amounts use exact cents and reject overprecision, exponent notation and out-of-range values", () => {
  for (const [value, expected] of [
    [" 0.29 ", 29],
    ["0", 0],
    ["0.1", 10],
    ["00021.05", 2105],
    ["999999999.99", 99999999999],
    ["1000000000", null],
    ["2.011", null],
    ["", null],
    ["-1", null],
    ["1e3", null],
    ["6.", null],
  ])
    assert.equal(parseCents(value), expected);
  assert.equal(money(123456), "¥1,234.56");
  assert.equal(money(-220), "-¥2.20");
});

test("animated amounts retain grouping, signs, fixed precision and sub-unit labels", () => {
  for (const [cents, digits, expected] of [
    [123456, 2, "¥1,234.56"],
    [-220, 2, "-¥2.20"],
    [0, 1, "¥0.0"],
    [21457.14, 1, "¥214.6"],
    [9999.9, 1, "¥100.0"],
    [17900.27, 4, "¥179.0027"],
    [0.25, 6, "¥0.002500"],
    [0.000001, 6, "<¥0.000001"],
  ]) {
    const { prefix = "", value, format } = moneyParts(cents, digits);
    assert.equal(prefix + value.toLocaleString("zh-CN", format), expected);
  }
});

test("quick entry and editing require positive amounts while a deposit may have a zero balance", () => {
  assert.deepEqual(readAmount("16"), { amountCents: 1600 });
  assert.deepEqual(readAmount("0.01"), { amountCents: 1 });
  assert.deepEqual(readAmount("0", true), { amountCents: 0 });
  for (const value of ["", "0.00", "1.234", "-1", "1000000000"]) {
    const result = readAmount(value);
    assert.match(result.error, /0\.01/);
    assert.equal(result.amountCents, undefined);
  }
});

test("monthly loan dates preserve the agreed day and show short-month adjustments", () => {
  assert.equal(loanDueLabel(null, "2026-12"), "未设置还款日");
  assert.equal(loanDueLabel(1, "2026-12"), "每月 1 号还款");
  assert.equal(loanDueLabel(31, "2026-12"), "每月 31 号还款");
  assert.equal(loanDueLabel(31, "2026-04"), "每月 31 号还款（本月 30 号）");
  assert.equal(loanDueLabel(29, "2027-02"), "每月 29 号还款（本月 28 号）");
  assert.equal(loanDueLabel(31, "2028-02"), "每月 31 号还款（本月 29 号）");
});

test("loan totals cap the final payment and exclude settled loans from monthly dues", () => {
  assert.deepEqual(summarizeLoans([]), {
    total: 0,
    remaining: 0,
    monthly: 0,
    rows: [],
  });
  const first = {
    amountCents: 120000,
    monthlyCents: 10000,
    repaidCents: 20000,
  };
  const last = { amountCents: 10001, monthlyCents: 1000, repaidCents: 9900 };
  const settled = { amountCents: 500, monthlyCents: 500, repaidCents: 500 };
  assert.deepEqual(summarizeLoans([first, last, settled]), {
    total: 130501,
    remaining: 100101,
    monthly: 10101,
    rows: [
      { loan: first, balance: 100000, due: 10000 },
      { loan: last, balance: 101, due: 101 },
      { loan: settled, balance: 0, due: 0 },
    ],
  });
});

const salary = { amountCents: 864000, payday: 31 };
const entries = [
  { date: "2028-02-04", kind: "income", category: "工资", amountCents: 400000 },
  { date: "2028-02-04", kind: "income", category: "奖金", amountCents: 50 },
  { date: "2028-02-04", kind: "variable", category: "餐饮", amountCents: 11 },
  { date: "2028-02-02", kind: "variable", category: "餐饮", amountCents: 21 },
  { date: "2028-02-01", kind: "income", category: "工资", amountCents: 180000 },
  { date: "2028-02-01", kind: "fixed", category: "房租", amountCents: 2899 },
];
const state = { month: "2028-02", entries, salary, assets: [] };

test("ledger filters combine fixed and variable expenses and subtotal only matching entries", () => {
  const date = "2028-02-01";
  const rent = { date, kind: "fixed", category: "房租", amountCents: 250000 };
  const meal = { date, kind: "variable", category: "餐饮", amountCents: 1200 };
  const salary = {
    date,
    kind: "income",
    category: "工资",
    amountCents: 600000,
  };
  const ledger = [rent, salary, meal];
  const filtered = (filter) =>
    ledger.filter((entry) =>
      matchesEntryFilter(entry, { ...allEntries, kind: filter }),
    );

  assert.deepEqual(filtered("all"), ledger);
  assert.deepEqual(filtered("income"), [salary]);
  assert.deepEqual(filtered("fixed"), [rent]);
  assert.deepEqual(filtered("variable"), [meal]);
  assert.deepEqual(groupByDay(filtered("expense")), [
    [date, { entries: [rent, meal], income: 0, expense: 251200 }],
  ]);
});

test("ledger pages slice rows after filtering, keeping full daily and monthly totals", () => {
  const meals = Array.from({ length: 12 }, (_, id) => ({
    id,
    date: "2028-02-02",
    kind: "variable",
    category: "餐饮",
    note: "午餐",
    amountCents: 100,
  }));
  const rows = [entries[0], ...meals, entries[5]];
  const first = ledgerPage(rows, allEntries, 1);
  const second = ledgerPage(rows, allEntries, 2);
  assert.equal(first.count, 14);
  assert.equal(first.pageCount, 2);
  assert.deepEqual(
    [first.start, first.end, second.start, second.end],
    [0, 10, 10, 14],
  );
  assert.deepEqual(
    [...first.days, ...second.days].flatMap(([, day]) => day.entries),
    rows,
  );
  assert.equal(first.days[1][1].expense, 1200);
  assert.equal(second.days[0][1].expense, 1200);
  assert.equal(second.expense, 4099);
  assert.equal(second.income, 400000);

  const filtered = ledgerPage(
    rows,
    { ...allEntries, category: "餐饮", query: "午餐" },
    2,
  );
  assert.equal(filtered.expense, 1200);
  assert.equal(filtered.income, 0);
  assert.equal(filtered.count, 12);
  assert.deepEqual(filtered.matches, meals);
  assert.deepEqual(filtered.days[0][1].entries, meals.slice(10));
});

test("monthly category shares use separate totals and combine fixed and ordinary expenses", () => {
  const rows = Array.from({ length: 11 }, () => ({
    ...entries[2],
    amountCents: 100,
  }));
  const summary = summarizeMonth(
    {
      ...state,
      entries: [
        ...rows,
        { ...entries[2], kind: "fixed", amountCents: 100 },
        { ...entries[5], amountCents: 400 },
        { ...entries[0], amountCents: 2000 },
        { ...entries[1], amountCents: 2000 },
      ],
    },
    "2028-02-04",
  );
  assert.deepEqual(summary.expenseCategories[0], {
    name: "餐饮",
    amount: 1200,
    count: 12,
  });
  assert.equal(
    expenseShare(summary.expenseCategories[0].amount, summary.expense),
    "75%",
  );
  assert.equal(
    expenseShare(summary.incomeCategories[0].amount, summary.income),
    "50%",
  );
  assert.deepEqual(
    summarizeMonth({ ...state, entries: rows }, "2028-02-04").incomeCategories,
    [],
  );
});

test("category rankings compare amounts or transaction counts without changing category colors", () => {
  const rows = [
    { name: "房租", amount: 300000, count: 1 },
    { name: "餐饮", amount: 90000, count: 18 },
    { name: "交通", amount: 10000, count: 1 },
  ];
  const counts = categoryRanking(rows, "count");
  const amounts = categoryRanking(rows, "amount");
  assert.deepEqual(
    counts.map((row) => [row.name, row.value, row.share]),
    [
      ["餐饮", 18, "90%"],
      ["房租", 1, "5%"],
      ["交通", 1, "5%"],
    ],
  );
  assert.equal(counts[0].colorIndex, amounts[1].colorIndex);
  assert.deepEqual(
    amounts.map((row) => row.share),
    ["75%", "22.5%", "2.5%"],
  );
  assert.equal(counts[0].fraction, 0.9);
  assert.equal(categoryRanking(rows.slice(0, 1), "amount")[0].share, "100%");
  assert.deepEqual(categoryRanking([], "count"), []);
});

test("ledger falls back to the last populated page when a page disappears", () => {
  const last = ledgerPage(entries, allEntries, 2);
  assert.equal(last.page, 1);
  assert.deepEqual(last.days, groupByDay(entries));
  const empty = ledgerPage([], allEntries, 2);
  assert.deepEqual([empty.page, empty.count, empty.days], [1, 0, []]);
});

test("ledger search combines type, category, date, note and exact yuan amount", () => {
  const meal = {
    date: "2026-12-14",
    kind: "fixed",
    category: "餐饮",
    amountCents: 123400,
    note: "A店 午餐",
  };
  const matches = (query, patch = {}) =>
    matchesEntryFilter(meal, { ...allEntries, query, ...patch });
  for (const q of [
    "",
    "  ",
    "餐饮",
    " a店 ",
    "午餐",
    "1234",
    "¥1,234.00",
    "12/14",
    "12月14日",
    "2026-12-14",
  ]) {
    assert.ok(matches(q, { kind: "expense", category: "餐饮" }), q);
  }
  for (const q of ["12", "1234.01", "晚餐", "12-13"])
    assert.equal(matches(q), false, q);
  assert.equal(matches("午餐", { kind: "variable" }), false);
  assert.equal(matches("午餐", { category: "房租" }), false);
  assert.equal(matches("午餐", { kind: "fixed", category: "餐饮" }), true);
});

test("selecting all search results keeps literal commas distinct from grouped amounts", () => {
  const amount = { ...entries[2], id: 1, amountCents: 123400, note: "" };
  const note = { ...entries[2], id: 2, note: "单号 12,34" };
  const search = (query) =>
    ledgerPage([amount, note], { ...allEntries, query }, 1).matches;
  assert.deepEqual(search("12,34"), [note]);
  for (const query of [",1234", "1234,", "1,,234", "1,234.0,0"])
    assert.deepEqual(search(query), [], query);
  assert.deepEqual(search("￥1,234.00"), [amount]);
  assert.deepEqual(search("1234.0"), [amount]);
});

test("expense shares exclude income and distinguish tiny and empty totals", () => {
  const { fixed, variable, expense } = summarizeMonth(state, "2028-02-04");
  assert.equal(expenseShare(fixed, expense), "98.9%");
  assert.equal(expenseShare(variable, expense), "1.1%");
  assert.equal(expenseShare(0, 0), "—");
  assert.equal(expenseShare(0, 100), "0%");
  assert.equal(expenseShare(100, 100), "100%");
  assert.equal(expenseShare(1, 100000), "<0.1%");
  assert.equal(expenseShare(99999, 100000), ">99.9%");
});

test("monthly cash flow, daily amounts and categories count all expenses and only posted income", () => {
  const result = summarizeMonth(state, "2028-02-04");
  assert.equal(result.income, 580050);
  assert.equal(result.expense, 2931);
  assert.equal(result.balance, 577119);
  assert.equal(result.fixed, 2899);
  assert.equal(result.variable, 32);
  assert.equal(result.todayExpense, 11);
  assert.equal(result.elapsedDays, 4);
  assert.equal(result.average, 733);
  assert.deepEqual(result.expenseCategories, [
    { name: "房租", amount: 2899, count: 1 },
    { name: "餐饮", amount: 32, count: 2 },
  ]);
  assert.deepEqual(result.incomeCategories, [
    { name: "工资", amount: 580000, count: 2 },
    { name: "奖金", amount: 50, count: 1 },
  ]);
  assert.equal(result.salaryCents, 580000);
  assert.deepEqual(result.paydays, ["2028-02-01", "2028-02-04"]);
  const days = groupByDay(entries);
  assert.deepEqual(
    days.map(([date, d]) => [date, d.expense, d.income]),
    [
      ["2028-02-04", 11, 400050],
      ["2028-02-02", 21, 0],
      ["2028-02-01", 2899, 180000],
    ],
  );
  assert.deepEqual(days[0][1].entries, entries.slice(0, 3));
  assert.equal(summarizeMonth(state, "2028-03-01").average, 101);
});

test("a salary estimate is only for the current clock, never an automatic income or a past-month estimate", () => {
  const empty = { ...state, entries: [] };
  const summary = summarizeMonth(empty, "2028-02-16");
  assert.equal(summary.salaryCents, salary.amountCents);
  assert.equal(summary.income, 0);
  assert.equal(summary.balance, 0);
  assert.equal(summary.average, 0);
  assert.equal(summarizeMonth(empty, "2028-03-01").salaryCents, 0);
  assert.equal(
    summarizeMonth({ ...empty, salary: null }, "2028-02-16").salaryCents,
    0,
  );
  const assets = [
    { kind: "fixed", amountCents: 2199 },
    { kind: "liquid", amountCents: 590 },
    { kind: "liquid", amountCents: 211 },
  ];
  assert.deepEqual(assetTotals(assets), {
    fixed: 2199,
    liquid: 801,
    total: 3000,
  });
  assert.equal(
    summarizeMonth({ ...state, assets, entries: [entries[2]] }, "2028-02-04")
      .balance,
    -11,
  );
});

test("clock uses full calendar days, rolls over at Beijing midnight and handles short months", () => {
  assert.equal(shiftMonth("2027-12", 1), "2028-01");
  assert.equal(shiftMonth("2028-01", -1), "2027-12");
  assert.equal(daysInMonth("2028-02"), 29);
  assert.equal(paydayDate("2028-02", 31), "2028-02-29");
  assert.equal(paydayDate("2027-02", 30), "2027-02-28");
  assert.equal(paydayDate("2027-04", 31), "2027-04-30");
  assert.equal(paydayDate("2027-03", 5), "2027-03-05");
  const rates = salaryRates(29 * 86400, 29);
  assert.deepEqual(rates, {
    daily: 86400,
    hourly: 3600,
    minute: 60,
    second: 1,
  });
  const midnight = Date.parse("2028-02-29T16:00:00Z");
  assert.equal(secondsToday(midnight - 1, "2028-02-29"), 86399);
  assert.equal(secondsToday(midnight, "2028-03-01"), 0);
  assert.equal(secondsToday(midnight + 1000, "2028-03-01"), 1);
});

test("rule amounts accept multiple choices in cents without changing their order", () => {
  assert.deepEqual(
    readAmountOptions([1500], "10、15，12.35,20 10"),
    [1500, 1000, 1235, 2000],
  );
  assert.deepEqual(readAmountOptions([600], ""), [600]);
  assert.equal(readAmountOptions([], ""), null);
  for (const invalid of ["10,0", "-1", "10.123", "12元"])
    assert.equal(readAmountOptions([100], invalid), null);
});

test("monthly chart keeps missing months on the time axis across year boundaries", () => {
  const series = spendingSeries("2026-02", [
    { month: "2025-12", amountCents: 101 },
  ]);
  assert.equal(series.length, 12);
  assert.equal(series[0].month, "2025-03");
  assert.deepEqual(series.slice(-3), [
    { month: "2025-12", amountCents: 101 },
    { month: "2026-01", amountCents: 0 },
    { month: "2026-02", amountCents: 0 },
  ]);
  assert.deepEqual(spendingSeries("0001-01", []), [
    { month: "0001-01", amountCents: 0 },
  ]);
});
