import assert from "node:assert/strict";
import { test } from "vitest";
import { fixture } from "./fixture.mjs";

const base = "/api/savings";
const entry = {
  date: "2026-10-13",
  kind: "variable",
  category: "餐饮",
  amountCents: 1799,
  note: "午饭",
};
const asset = { name: "活期卡", kind: "liquid", amountCents: 93000 };
const salary = { amountCents: 900000, payday: 31 };

async function read(f, month) {
  const response = await f.send("GET", base + (month ? "?month=" + month : ""));
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  return response.json();
}
async function write(f, method, path, body, expected = 204) {
  if (method === "POST" && path === "/entries")
    body = { requestId: crypto.randomUUID().replaceAll("-", ""), ...body };
  const response = await f.send(method, base + path, body);
  assert.equal(
    response.status,
    expected,
    method + " " + path + " " + (await response.text()),
  );
}

test("收支新建重试不会重复记账，主动再记一笔可保留相同内容", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const first = { ...entry, requestId: "a".repeat(32) };
  await write(f, "POST", "/entries", { ...first, amountCents: 0 }, 400);
  await write(f, "POST", "/entries", first);
  const before = await read(f);
  await write(f, "POST", "/entries", { ...first, note: " 午饭 " });
  await write(f, "POST", "/entries", { ...first, amountCents: 2000 }, 409);
  assert.deepEqual(await read(f), before);
  await write(f, "POST", "/entries", { ...entry, requestId: "b".repeat(32) });
  const saved = await read(f);
  assert.equal(saved.entries.length, 2);
  assert.equal(saved.monthlyExpenses[0].amountCents, 2 * entry.amountCents);
  const [original] = before.entries;
  await write(f, "PUT", "/entries/" + original.id, {
    ...entry,
    note: "已编辑",
    version: original.version,
  });
  await write(f, "POST", "/entries", first, 409);
  assert.equal((await read(f)).entries[1].note, "已编辑");
  for (const requestId of [undefined, "", "invalid"])
    await write(f, "POST", "/entries", { ...entry, requestId }, 400);
});

test("an unrepresentable path ID never updates or deletes a neighboring savings record", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await write(f, "POST", "/assets", asset);
  const [{ version }] = (await read(f)).assets;
  // SQLite distinguishes these two IDs, but JavaScript Number rounds them to the same value.
  await f.db.prepare("UPDATE savings_assets SET id=9007199254740992").run();
  const path = "/assets/9007199254740993";
  await write(f, "PUT", path, { ...asset, name: "改名", version }, 400);
  await write(f, "DELETE", path, { version }, 400);
  const saved = await f.db
    .prepare("SELECT name, version FROM savings_assets")
    .first();
  assert.deepEqual(saved, { name: asset.name, version });
});

test("savings requires a session and keeps the ledger separate from deposits, salary settings and plan exports", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("GET", base)).status, 401);
  await write(f, "POST", "/entries", entry, 401);
  await write(f, "POST", "/assets", asset, 401);
  await write(f, "POST", "/salary", salary, 401);
  await f.setup();
  assert.deepEqual(await read(f), {
    month: "2026-10",
    monthlyExpenses: [],
    pending: [],
    rules: [],
    entries: [],
    assets: [],
    loans: [],
    salary: null,
  });
  await write(f, "POST", "/salary", salary);
  await write(f, "POST", "/salary", salary, 409);
  await write(f, "POST", "/assets", asset);
  await write(f, "POST", "/assets", {
    name: "  一年定期  ",
    kind: "fixed",
    amountCents: 400000,
  });
  const configured = await read(f);
  assert.equal(configured.entries.length, 0);
  assert.equal(configured.salary.payday, 31);
  assert.equal(configured.salary.amountCents, 900000);
  assert.deepEqual(
    configured.assets.map((a) => a.name),
    ["一年定期", "活期卡"],
  );
  const pay = {
    date: "2026-10-10",
    kind: "income",
    category: "工资",
    amountCents: 928888,
  };
  await write(f, "POST", "/entries", pay);
  await write(f, "PUT", "/salary", {
    ...salary,
    payday: 5,
    version: configured.salary.version,
  });
  await write(
    f,
    "DELETE",
    "/salary",
    { version: configured.salary.version },
    409,
  );
  const changed = await read(f);
  assert.equal(changed.salary.payday, 5);
  assert.equal(changed.entries[0].note, "");
  assert.equal(changed.entries[0].amountCents, pay.amountCents);
  assert.equal(changed.entries[0].date, pay.date);
  assert.deepEqual(changed.assets, configured.assets);
  const card = changed.assets[1];
  await write(f, "PUT", "/assets/" + card.id, {
    ...asset,
    amountCents: 0,
    version: card.version,
  });
  await write(
    f,
    "DELETE",
    "/assets/" + card.id,
    { version: card.version },
    409,
  );
  const current = await read(f);
  assert.equal(current.assets[1].amountCents, 0);
  await write(f, "DELETE", "/salary", { version: current.salary.version });
  await write(f, "DELETE", "/assets/" + card.id, {
    version: current.assets[1].version,
  });
  const final = await read(f);
  assert.equal(final.salary, null);
  assert.equal(final.assets.length, 1);
  assert.deepEqual(final.entries, changed.entries);
  const previous = await read(f, "2026-09");
  assert.deepEqual(previous.assets, final.assets);
  assert.deepEqual(previous.entries, []);
  const exported = await (await f.send("GET", "/api/export")).json();
  assert.ok(!("savings" in exported));
  assert.ok(!JSON.stringify(exported).includes("一年定期"));
});

test("loans persist across months without changing the ledger or deposits", async (t) => {
  const f = await fixture(t);
  const loan = {
    name: "平台甲",
    amountCents: 123456,
    monthlyCents: 12346,
    dueDay: 31,
  };
  await write(f, "POST", "/loans", loan, 401);
  await f.setup();
  for (const dueDay of [undefined, null, 0, 32, 1.5, "15"])
    await write(f, "POST", "/loans", { ...loan, dueDay }, 400);
  for (const patch of [
    { name: " " },
    { name: "借".repeat(33) },
    { amountCents: 0 },
    { amountCents: 100000000000 },
    { monthlyCents: undefined },
    { monthlyCents: 0 },
    { monthlyCents: 123457 },
    { monthlyCents: 1.5 },
    { repaidCents: -1 },
    { repaidCents: 123457 },
    { repaidCents: "1" },
  ])
    await write(f, "POST", "/loans", { ...loan, ...patch }, 400);

  await write(f, "POST", "/assets", asset);
  const before = await read(f);
  await write(f, "POST", "/loans", { ...loan, name: " 平台甲 " });
  await write(f, "POST", "/loans", {
    ...loan,
    name: "平台乙",
    repaidCents: 125,
  });
  const { loans, ...rest } = await read(f);
  assert.deepEqual({ ...rest, loans: [] }, before);
  assert.deepEqual((await read(f, "2026-09")).loans, loans);
  assert.deepEqual(
    loans.map(({ id, version, ...fields }) => fields),
    [
      { ...loan, name: "平台乙", repaidCents: 125 },
      { ...loan, repaidCents: 0 },
    ],
  );
  const path = "/loans/" + loans[1].id;
  const edit = {
    ...loan,
    version: loans[1].version,
    dueDay: 1,
    repaidCents: loan.amountCents,
  };
  await write(f, "PUT", path, { ...edit, dueDay: 32 }, 400);
  await write(f, "PUT", path, edit);
  await write(f, "PUT", path, edit, 409);
  await write(f, "DELETE", path, { version: edit.version }, 409);
  const settled = (await read(f)).loans[1];
  assert.equal(settled.dueDay, 1);
  assert.equal(settled.repaidCents, loan.amountCents);
  await write(f, "DELETE", path, { version: settled.version });
  assert.deepEqual(await read(f), { ...before, loans: [loans[0]] });
  assert.ok(
    !(await (await f.send("GET", "/api/export")).text()).includes("平台乙"),
  );
});

test("bulk deletion checks the whole selection and leaves other entries intact", async (t) => {
  const f = await fixture(t);
  const month = "2026-10";
  const remove = (items, expected = 204) =>
    write(f, "DELETE", "/entries", { month, items }, expected);
  await remove([], 401);
  await f.setup();
  for (const patch of [
    {},
    { kind: "income", category: "工资" },
    { kind: "fixed" },
    { date: "2026-09-30" },
  ])
    await write(f, "POST", "/entries", { ...entry, ...patch });
  const before = await read(f);
  const [fixed, salary, meal] = before.entries;
  const [previous] = (await read(f, "2026-09")).entries;
  const ref = ({ id, version }) => ({ id, version });
  for (const invalid of [
    [],
    [null],
    [ref(meal), ref(meal)],
    [{ id: 1 }],
    [ref(meal), { id: 0, version: "x" }],
  ])
    await remove(invalid, 400);
  await remove([ref(meal), ref(previous)], 409);
  assert.deepEqual(await read(f), before);
  await write(f, "PUT", "/entries/" + meal.id, {
    ...entry,
    note: "修改过",
    version: meal.version,
  });
  await remove([ref(fixed), ref(meal)], 409);
  const updated = await read(f);
  assert.equal(updated.entries.length, 3);
  const selection = [ref(fixed), ref(salary)];
  await remove(selection);
  assert.deepEqual((await read(f)).entries, [updated.entries[2]]);
  await remove([ref(fixed), ref(updated.entries[2])], 409);
  assert.deepEqual((await read(f)).entries, [updated.entries[2]]);
  assert.deepEqual((await read(f, "2026-09")).entries, [previous]);
});

test("daily entries persist, sort newest first, move between months and reject stale edits", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await write(f, "POST", "/entries", entry);
  await write(f, "POST", "/entries", {
    ...entry,
    date: "2026-10-01",
    kind: "fixed",
    category: "房租",
    amountCents: 200000,
  });
  await write(f, "POST", "/entries", { ...entry, note: "  晚饭  " });
  const { entries } = await read(f);
  assert.deepEqual(
    entries.map((e) => [e.date, e.kind, e.note]),
    [
      ["2026-10-13", "variable", "晚饭"],
      ["2026-10-13", "variable", "午饭"],
      ["2026-10-01", "fixed", "午饭"],
    ],
  );
  const path = "/entries/" + entries[1].id;
  const corrected = {
    ...entry,
    version: entries[1].version,
    date: "2026-09-30",
    amountCents: 1,
  };
  await write(f, "PUT", path, corrected);
  await write(f, "PUT", path, corrected, 409);
  await write(f, "DELETE", path, { version: corrected.version }, 409);
  assert.equal((await read(f)).entries.length, 2);
  const september = (await read(f, "2026-09")).entries;
  assert.equal(september.length, 1);
  assert.equal(september[0].id, entries[1].id);
  assert.equal(september[0].amountCents, 1);
  await write(f, "DELETE", path, { version: september[0].version });
  assert.deepEqual((await read(f, "2026-09")).entries, []);
  await f.now("2026-10-31T15:59:59Z");
  await write(f, "POST", "/entries", { ...entry, date: "2026-11-01" }, 400);
  assert.equal((await read(f)).entries.length, 2);
  await f.now("2026-10-31T16:00:00Z");
  await write(f, "POST", "/entries", { ...entry, date: "2026-11-01" });
  assert.equal((await read(f)).entries.length, 1);
  assert.equal((await read(f, "2026-10")).entries.length, 2);
});

test("reject invalid dates, fractional cents, mismatched income and expense types or invalid settings", async (t) => {
  const f = await fixture(t);
  await f.setup();
  for (const month of ["2026-00", "2026-11", "2026-1", "0000-02", ""]) {
    assert.equal((await f.send("GET", base + "?month=" + month)).status, 400);
  }
  for (const patch of [
    { date: "2026-02-29" },
    { date: "2026-10-14" },
    { date: undefined },
    { amountCents: "99" },
    { amountCents: 1.2 },
    { amountCents: 0 },
    { amountCents: 100000000000 },
    { category: "工资" },
    { kind: "income" },
    { kind: "credit" },
    { category: "" },
    { note: "x".repeat(81) },
    { version: "bogus" },
  ])
    await write(f, "POST", "/entries", { ...entry, ...patch }, 400);
  for (const patch of [
    { kind: "other" },
    { name: " " },
    { name: "x".repeat(33) },
    { amountCents: -1 },
  ])
    await write(f, "POST", "/assets", { ...asset, ...patch }, 400);
  for (const payday of [0, 32, 1.5, "15", undefined])
    await write(f, "POST", "/salary", { ...salary, payday }, 400);
  await write(f, "POST", "/salary", { ...salary, amountCents: 0 }, 400);
  assert.deepEqual(await read(f), {
    month: "2026-10",
    monthlyExpenses: [],
    pending: [],
    rules: [],
    entries: [],
    assets: [],
    loans: [],
    salary: null,
  });
});

test("adding the savings tables preserves an existing account and its plans", async (t) => {
  const f = await fixture(t, {}, 37);
  await f.setup();
  const task = await f.create("today", "2026-10-13", "原有计划", 3);
  const legacyEntry = (kind) =>
    f.db
      .prepare(
        "INSERT INTO savings_entries(date,kind,category,note,amount_cents,version) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        entry.date,
        kind,
        entry.category,
        entry.note,
        entry.amountCents,
        kind,
      )
      .run();
  await f.migrateTo(38);
  await legacyEntry("fixed");
  await f.migrateTo(47);
  await f.db
    .prepare(
      `INSERT INTO savings_rules(name,category,frequency,start_date,amount_cents,max_cents,version)
    VALUES ('午饭','餐饮','daily','2027-01-01',1000,2000,'a'),('通勤','交通','daily','2027-01-01',600,NULL,'b')`,
    )
    .run();
  await f.migrateTo(48);
  await legacyEntry("variable");
  await write(f, "POST", "/assets", asset);
  await f.migrateTo(54);
  await f.db
    .prepare(
      `INSERT INTO savings_loans(name, amount_cents, monthly_cents, repaid_cents, version)
     VALUES ('原有贷款', 10000, 1000, 2000, 'original')`,
    )
    .run();
  await f.migrateTo();
  const upgraded = await read(f);
  const { id, ...loan } = upgraded.loans[0];
  assert.deepEqual(loan, {
    name: "原有贷款",
    amountCents: 10000,
    monthlyCents: 1000,
    repaidCents: 2000,
    version: "original",
    dueDay: null,
  });
  await write(f, "PUT", "/loans/" + id, { ...loan, dueDay: 15 });
  assert.equal((await read(f)).loans[0].dueDay, 15);
  assert.equal(upgraded.assets[0].amountCents, asset.amountCents);
  assert.deepEqual(
    upgraded.entries.map((e) => e.kind),
    ["variable", "fixed"],
  );
  assert.deepEqual(upgraded.pending, []);
  assert.deepEqual(
    upgraded.rules.map((r) => r.amountOptions),
    [[600], [1000, 2000]],
  );
  const board = await f.board();
  assert.equal(board.buckets.today[0].id, task.id);
});

test("expense rules produce a checklist, only confirmed actuals change the ledger", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const lunch = {
    name: "午饭",
    category: "餐饮",
    frequency: "daily",
    startDate: "2026-10-12",
    amountOptions: [1000, 1550, 2000, 1000],
  };
  const rent = {
    name: "房租",
    category: "房租",
    frequency: "monthly",
    startDate: "2026-01-31",
    amountOptions: [230000],
  };
  for (const patch of [
    { amountOptions: [] },
    { amountOptions: [1000, 0] },
    { amountOptions: [12.34] },
    { startDate: "2026-02-29" },
    { frequency: "never" },
    { category: "工资" },
  ])
    await write(f, "POST", "/rules", { ...lunch, ...patch }, 400);
  for (const rule of [
    rent,
    lunch,
    { ...rent, name: "通勤", frequency: "weekdays", startDate: "2026-10-10" },
  ])
    await write(f, "POST", "/rules", rule);
  const { entries, rules, pending } = await read(f);
  const [commute, food, house] = rules;
  assert.deepEqual(food.amountOptions, [1000, 1550, 2000]);
  assert.deepEqual(entries, []);
  assert.deepEqual((await read(f, "2026-02")).pending, [
    { ruleId: house.id, date: "2026-02-28" },
  ]);
  assert.deepEqual(
    pending.map((p) => p.date),
    ["2026-10-13", "2026-10-13", "2026-10-12", "2026-10-12"],
  );
  const items = [
    { ...pending[0], version: commute.version, amountCents: 600 },
    { ...pending[1], version: food.version, amountCents: 1750 },
  ];
  const month = "2026-10";
  await write(
    f,
    "POST",
    "/pending",
    { month, items: [items[0], { ...items[1], amountCents: 0 }] },
    400,
  );
  assert.equal((await read(f)).entries.length, 0);
  await write(f, "POST", "/pending", { month, items });
  await write(f, "POST", "/pending", { month, items }, 409);
  const posted = await read(f);
  assert.equal(posted.pending.length, 2);
  assert.deepEqual(
    posted.entries.map((e) => e.amountCents).sort((a, b) => a - b),
    [600, 1750],
  );
  assert.ok(posted.entries.every((e) => e.kind === "fixed"));
  await write(f, "PUT", "/rules/" + food.id, {
    ...lunch,
    name: "晚饭",
    version: food.version,
  });
  await write(
    f,
    "POST",
    "/pending",
    { month, items: [{ ...items[1], date: "2026-10-12" }] },
    409,
  );
  await write(f, "DELETE", "/rules/" + commute.id, {
    version: commute.version,
  });
  assert.deepEqual((await read(f)).entries, posted.entries);
  assert.equal((await read(f)).pending.length, 1);
  assert.equal(posted.entries.find((e) => e.amountCents === 1750).note, "午饭");
  await write(f, "POST", "/pending", {
    month: "2026-02",
    items: [
      {
        ruleId: house.id,
        date: "2026-02-28",
        version: house.version,
        amountCents: 230000,
      },
    ],
  });
  assert.equal((await read(f, "2026-02")).entries[0].note, "");
});

test("固定开支跨月改期仍按原到期日去重，改成收入后可重新确认", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await write(f, "POST", "/rules", {
    name: entry.note,
    category: entry.category,
    frequency: "daily",
    startDate: entry.date,
    amountOptions: [entry.amountCents],
  });
  const { month, rules, pending } = await read(f);
  const items = [
    {
      ...pending[0],
      version: rules[0].version,
      amountCents: entry.amountCents,
    },
  ];
  await write(f, "POST", "/pending", { month, items });
  const [posted] = (await read(f)).entries;
  const path = "/entries/" + posted.id;
  const date = "2026-09-30";
  await write(f, "PUT", path, {
    ...entry,
    kind: "fixed",
    date,
    version: posted.version,
  });
  assert.deepEqual((await read(f)).pending, []);
  await write(f, "POST", "/pending", { month, items }, 409);
  const [moved] = (await read(f, "2026-09")).entries;
  await write(f, "PUT", path, {
    ...entry,
    date,
    kind: "income",
    category: "红包",
    version: moved.version,
  });
  assert.deepEqual((await read(f)).pending, pending);
  await write(f, "POST", "/pending", { month, items });
  const current = await read(f);
  assert.deepEqual(current.pending, []);
  assert.deepEqual(current.monthlyExpenses, [
    { month, amountCents: entry.amountCents },
  ]);
  const [income] = (await read(f, "2026-09")).entries;
  assert.equal(income.id, posted.id);
  assert.equal(income.kind, "income");
});

test("升级释放历史收入和普通支出占用的待记日期，保留固定开支与账本", async (t) => {
  const f = await fixture(t, {}, 75);
  await f.setup();
  await write(f, "POST", "/rules", {
    name: "通勤",
    category: "交通",
    frequency: "daily",
    startDate: "2026-10-11",
    amountOptions: [600],
  });
  const {
    month,
    rules: [rule],
    pending,
  } = await read(f);
  const items = pending.map((due) => ({
    ...due,
    version: rule.version,
    amountCents: 600,
  }));
  await write(f, "POST", "/pending", { month, items });
  // 模拟旧版编辑保留来源规则与到期日的明细。
  await f.db
    .prepare(
      "UPDATE savings_entries SET kind='income', category='工资' WHERE date='2026-10-13'",
    )
    .run();
  await f.db
    .prepare(
      "UPDATE savings_entries SET kind='variable' WHERE date='2026-10-12'",
    )
    .run();
  const before = await read(f);
  assert.deepEqual(before.pending, []);
  await f.migrateTo();
  const reopened = pending.slice(0, 2);
  assert.deepEqual(await read(f), { ...before, pending: reopened });
  await write(f, "POST", "/pending", { month, items: items.slice(0, 2) });
  assert.deepEqual((await read(f)).pending, []);
});

test("整月多条每日固定开支可以一次确认，重复提交不会重复记账", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const month = "2026-09";
  for (let i = 1; i <= 7; i++) {
    await write(f, "POST", "/rules", {
      name: `固定开支 ${i}`,
      category: "餐饮",
      frequency: "daily",
      startDate: month + "-01",
      amountOptions: [1200],
    });
  }
  const { pending, rules } = await read(f, month);
  const items = pending.map(({ date, ruleId }) => ({
    date,
    ruleId,
    version: rules.find((rule) => rule.id === ruleId).version,
    amountCents: 1200,
  }));
  assert.equal(items.length, 210);
  await write(f, "POST", "/pending", { month, items });
  await write(f, "POST", "/pending", { month, items }, 409);
  const result = await read(f, month);
  assert.equal(result.entries.length, items.length);
  assert.deepEqual(result.pending, []);
});

test("monthly spending includes only posted expenses in the twelve months ending at the selected month", async (t) => {
  const f = await fixture(t);
  await f.setup();
  for (const date of ["2025-10-31", "2025-11-01", "2026-10-13"])
    await write(f, "POST", "/entries", { ...entry, date });
  await write(f, "POST", "/entries", {
    ...entry,
    kind: "fixed",
    amountCents: 101,
  });
  await write(f, "POST", "/entries", {
    ...entry,
    kind: "income",
    category: "工资",
  });
  assert.deepEqual((await read(f)).monthlyExpenses, [
    { month: "2025-11", amountCents: 1799 },
    { month: "2026-10", amountCents: 1900 },
  ]);
  assert.deepEqual((await read(f, "2026-09")).monthlyExpenses, [
    { month: "2025-10", amountCents: 1799 },
    { month: "2025-11", amountCents: 1799 },
  ]);
});
