import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  SAVINGS_MAX_CENTS,
  SAVINGS_NAME_LIMIT,
  SAVINGS_NOTE_LIMIT,
  type SavingsAsset,
  type SavingsEntry,
  type SavingsLoan,
  type SavingsRule,
  type SavingsSalary,
  type SavingsState,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mjs";
import { input, randomToken } from "./auth";
import { bad, HttpError, integer, parseDate, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
const batchMaxBytes = 1024 * 1024;

function dueDates(month: string, today: string, rules: SavingsRule[]) {
  const end = parseDate(month + "-01");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const last = end.getUTCDate();
  const pending: SavingsState["pending"] = [];
  for (let day = last; day >= 1; day--) {
    const date = month + "-" + String(day).padStart(2, "0");
    if (date > today) continue;
    const weekday = new Date(date).getUTCDay();
    for (const rule of rules) {
      if (date < rule.startDate) continue;
      if (rule.frequency === "weekdays" && (weekday === 0 || weekday === 6))
        continue;
      if (
        rule.frequency === "monthly" &&
        day !== Math.min(last, Number(rule.startDate.slice(-2)))
      )
        continue;
      pending.push({ ruleId: rule.id, date });
    }
  }
  return pending;
}

async function loadPending(db: DB, month: string, today: string) {
  const start = month + "-01";
  const [rules, posted] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, category, frequency, start_date AS startDate,
      amount_options AS amountOptions, version
      FROM savings_rules ORDER BY id DESC`,
      )
      .all<Omit<SavingsRule, "amountOptions"> & { amountOptions: string }>(),
    db
      .prepare(
        "SELECT rule_id AS ruleId, due_date AS date FROM savings_entries WHERE due_date BETWEEN ? AND ?",
      )
      .bind(start, month + "-31")
      .all<{ ruleId: number; date: string }>(),
  ]);
  const done = new Set(posted.results.map((p) => p.ruleId + ":" + p.date));
  const parsedRules: SavingsRule[] = rules.results.map((rule) => ({
    ...rule,
    amountOptions: JSON.parse(rule.amountOptions),
  }));
  const pending = dueDates(month, today, parsedRules).filter(
    (p) => !done.has(p.ruleId + ":" + p.date),
  );
  return { pending, rules: parsedRules };
}

async function loadSavings(
  db: DB,
  month: string,
  today: string,
): Promise<SavingsState> {
  const start = `${month}-01`;
  parseDate(start);
  if (start > today) bad("请选择本月或更早的月份");
  const end = month === today.slice(0, 7) ? today : month + "-31";
  const [entries, assets, loans, salary, checklist, monthlyExpenses] =
    await Promise.all([
      db
        .prepare(
          `SELECT id, date, kind, category, note, amount_cents AS amountCents, version
       FROM savings_entries WHERE date BETWEEN ? AND ?
       ORDER BY date DESC, id DESC`,
        )
        .bind(start, end)
        .all<SavingsEntry>(),
      db
        .prepare(
          `SELECT id, name, kind, amount_cents AS amountCents, version
       FROM savings_assets ORDER BY kind, id DESC`,
        )
        .all<SavingsAsset>(),
      db
        .prepare(
          `SELECT id, name, amount_cents AS amountCents, monthly_cents AS monthlyCents,
       due_day AS dueDay, repaid_cents AS repaidCents, version FROM savings_loans ORDER BY id DESC`,
        )
        .all<SavingsLoan>(),
      db
        .prepare(
          "SELECT amount_cents AS amountCents, payday, version FROM savings_salary",
        )
        .first<SavingsSalary>(),
      loadPending(db, month, today),
      db
        .prepare(
          `SELECT substr(date, 1, 7) AS month, SUM(amount_cents) AS amountCents
      FROM savings_entries
      WHERE date BETWEEN date(?, '-11 months') AND ? AND kind != 'income'
      GROUP BY month ORDER BY month`,
        )
        .bind(start, end)
        .all<SavingsState["monthlyExpenses"][number]>(),
    ]);
  return {
    month,
    ...checklist,
    monthlyExpenses: monthlyExpenses.results,
    entries: entries.results,
    assets: assets.results,
    loans: loans.results,
    salary,
  };
}

function cents(value: unknown, allowZero = false) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < (allowZero ? 0 : 1) ||
    value > SAVINGS_MAX_CENTS
  )
    return bad("请输入有效的人民币金额，最多保留两位小数");
  return value;
}

async function saveEntry(
  db: DB,
  request: Request,
  id: number | undefined,
  today: string,
) {
  const body = await input(request, [
    "date",
    "amountCents",
    "kind",
    "category",
    "note",
    ...(id ? ["version"] : []),
  ]);
  const date = text(body.date);
  parseDate(date);
  if (date > today) bad("请选择今天或更早的日期");
  const kind = text(body.kind);
  if (!["income", "fixed", "variable"].includes(kind)) bad("请选择收支类型");
  const categories = kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const category = text(body.category);
  if (!categories.some((name) => name === category))
    bad("请选择对应的收支分类");
  const note = text(body.note, "").trim();
  if (note.length > SAVINGS_NOTE_LIMIT)
    bad(`备注最多 ${SAVINGS_NOTE_LIMIT} 个字`);
  const values = [
    date,
    kind,
    category,
    note,
    cents(body.amountCents),
    randomToken(16),
  ];
  return id
    ? db
        .prepare(
          `UPDATE savings_entries SET date=?, kind=?, category=?, note=?, amount_cents=?, version=?
         WHERE id=? AND version=?`,
        )
        .bind(...values, id, text(body.version))
    : db
        .prepare(
          `INSERT INTO savings_entries(date, kind, category, note, amount_cents, version)
         VALUES(?, ?, ?, ?, ?, ?)`,
        )
        .bind(...values);
}

async function deleteEntries(db: DB, request: Request) {
  const { month, items } = await input(
    request,
    ["month", "items"],
    batchMaxBytes,
  );
  const start = text(month) + "-01";
  parseDate(start);
  if (!Array.isArray(items) || !items.length) return bad("请选择要删除的收支");
  const ids = new Set<number>();
  const rows = items.map((item) => {
    const id = integer(item?.id);
    const version = text(item.version);
    if (ids.has(id) || !version) bad("请选择有效且不重复的收支记录");
    ids.add(id);
    return { id, version };
  });
  // 先核对整批记录，任一笔版本或月份不符时不删除任何记录。
  return db
    .prepare(
      `WITH selected AS (
    SELECT e.id FROM json_each(?) j JOIN savings_entries e
      ON e.id = (j.value ->> '$.id') AND e.version = (j.value ->> '$.version')
    WHERE e.date BETWEEN ? AND ?
  )
  DELETE FROM savings_entries WHERE id IN (SELECT id FROM selected)
    AND (SELECT count(*) FROM selected) = ?`,
    )
    .bind(JSON.stringify(rows), start, month + "-31", rows.length);
}

async function postPending(db: DB, request: Request, today: string) {
  const { month, items } = await input(
    request,
    ["month", "items"],
    batchMaxBytes,
  );
  if (!Array.isArray(items) || !items.length) return bad("请选择待记支出");
  const state = await loadPending(db, text(month), today);
  const due = new Set(state.pending.map((p) => p.ruleId + ":" + p.date));
  const rows = items.map((item) => {
    const ruleId = integer(item?.ruleId);
    const date = text(item.date);
    const version = text(item.version);
    if (
      !due.delete(ruleId + ":" + date) ||
      !state.rules.some((r) => r.id === ruleId && r.version === version)
    )
      throw new HttpError(409, "待记支出已变化，请重新核对", "conflict");
    return {
      ruleId,
      date,
      version,
      amount: cents(item.amountCents),
      token: randomToken(16),
    };
  });
  // Only insert if every selected occurrence is still pending and its rule is unchanged.
  return db
    .prepare(
      `WITH selected AS (
    SELECT r.id, r.category, r.name, j.value ->> '$.date' AS due,
      j.value ->> '$.amount' AS amount, j.value ->> '$.token' AS token
    FROM json_each(?) j JOIN savings_rules r
      ON r.id = (j.value ->> '$.ruleId') AND r.version = (j.value ->> '$.version')
    WHERE NOT EXISTS (SELECT 1 FROM savings_entries e
      WHERE e.rule_id = r.id AND e.due_date = (j.value ->> '$.date'))
  )
  INSERT INTO savings_entries(date,kind,category,note,amount_cents,version,rule_id,due_date)
  SELECT due,'fixed',category,CASE WHEN name = category THEN '' ELSE name END,amount,token,id,due FROM selected
  WHERE (SELECT count(*) FROM selected) = ?`,
    )
    .bind(JSON.stringify(rows), rows.length);
}

async function saveRule(db: DB, request: Request, id?: number) {
  const body = await input(request, [
    "name",
    "category",
    "frequency",
    "startDate",
    "amountOptions",
    ...(id ? ["version"] : []),
  ]);
  const name = text(body.name).trim();
  if (!name || name.length > SAVINGS_NAME_LIMIT) bad("请输入有效的支出名称");
  const category = text(body.category);
  if (!EXPENSE_CATEGORIES.some((value) => value === category))
    bad("请选择支出分类");
  const frequency = text(body.frequency);
  if (!["daily", "weekdays", "monthly"].includes(frequency))
    bad("请选择重复频率");
  const startDate = text(body.startDate);
  parseDate(startDate);
  if (!Array.isArray(body.amountOptions) || !body.amountOptions.length)
    return bad("请至少添加一个常用金额");
  const options = [...new Set(body.amountOptions.map((value) => cents(value)))];
  const values = [
    name,
    category,
    frequency,
    startDate,
    JSON.stringify(options),
    randomToken(16),
  ];
  return id
    ? db
        .prepare(
          `UPDATE savings_rules SET name=?, category=?, frequency=?, start_date=?,
       amount_options=?, version=? WHERE id=? AND version=?`,
        )
        .bind(...values, id, text(body.version))
    : db
        .prepare(
          `INSERT INTO savings_rules(name, category, frequency, start_date,
       amount_options, version) VALUES(?, ?, ?, ?, ?, ?)`,
        )
        .bind(...values);
}

async function saveAsset(db: DB, request: Request, id?: number) {
  const body = await input(request, [
    "name",
    "kind",
    "amountCents",
    ...(id ? ["version"] : []),
  ]);
  const name = text(body.name).trim();
  if (!name || name.length > SAVINGS_NAME_LIMIT)
    bad(`存款名称需要 1–${SAVINGS_NAME_LIMIT} 个字`);
  const kind = text(body.kind);
  if (kind !== "fixed" && kind !== "liquid") bad("请选择存款类型");
  const values = [name, kind, cents(body.amountCents, true), randomToken(16)];
  return id
    ? db
        .prepare(
          "UPDATE savings_assets SET name=?, kind=?, amount_cents=?, version=? WHERE id=? AND version=?",
        )
        .bind(...values, id, text(body.version))
    : db
        .prepare(
          "INSERT INTO savings_assets(name, kind, amount_cents, version) VALUES(?, ?, ?, ?)",
        )
        .bind(...values);
}

async function saveLoan(db: DB, request: Request, id?: number) {
  const body = await input(request, [
    "name",
    "amountCents",
    "monthlyCents",
    "dueDay",
    "repaidCents",
    ...(id ? ["version"] : []),
  ]);
  const name = text(body.name).trim();
  if (!name || name.length > SAVINGS_NAME_LIMIT)
    bad(`贷款平台需要 1–${SAVINGS_NAME_LIMIT} 个字`);
  const amount = cents(body.amountCents);
  const monthly = cents(body.monthlyCents);
  const dueDay = body.dueDay;
  if (
    typeof dueDay !== "number" ||
    !Number.isInteger(dueDay) ||
    dueDay < 1 ||
    dueDay > 31
  )
    return bad("还款日需要在 1–31 号之间");
  const repaid = cents(
    body.repaidCents === undefined ? 0 : body.repaidCents,
    true,
  );
  if (monthly > amount) bad("每月应还不能超过应还总额");
  if (repaid > amount) bad("累计已还不能超过应还总额");
  const values = [name, amount, monthly, dueDay, repaid, randomToken(16)];
  return id
    ? db
        .prepare(
          `UPDATE savings_loans SET name=?, amount_cents=?, monthly_cents=?,
           due_day=?, repaid_cents=?, version=? WHERE id=? AND version=?`,
        )
        .bind(...values, id, text(body.version))
    : db
        .prepare(
          `INSERT INTO savings_loans(name, amount_cents, monthly_cents, due_day, repaid_cents, version)
           VALUES(?, ?, ?, ?, ?, ?)`,
        )
        .bind(...values);
}

async function saveSalary(db: DB, request: Request) {
  const create = request.method === "POST";
  const body = await input(request, [
    "amountCents",
    "payday",
    ...(create ? [] : ["version"]),
  ]);
  const payday = body.payday;
  if (
    typeof payday !== "number" ||
    !Number.isInteger(payday) ||
    payday < 1 ||
    payday > 31
  )
    return bad("发薪日需要在 1–31 号之间");
  const values = [cents(body.amountCents), payday, randomToken(16)];
  return create
    ? db
        .prepare(
          "INSERT INTO savings_salary(id, amount_cents, payday, version) VALUES(1, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
        )
        .bind(...values)
    : db
        .prepare(
          "UPDATE savings_salary SET amount_cents=?, payday=?, version=? WHERE id=1 AND version=?",
        )
        .bind(...values, text(body.version));
}

export async function savingsRoute(
  request: Request,
  db: DB,
  now: Date,
  url: URL,
) {
  const today = beijingDate(now);
  const path = url.pathname.slice("/api/savings".length);
  if (!path && request.method === "GET") {
    const month = url.searchParams.get("month") ?? today.slice(0, 7);
    return Response.json(await loadSavings(db, month, today));
  }

  const match = /^\/(entries|assets|loans|rules)(?:\/([1-9]\d*))?$/.exec(path);
  const id = match?.[2] ? Number(match[2]) : undefined;
  const salary = path === "/salary";
  const { method } = request;
  let statement: D1PreparedStatement;
  if (method === "DELETE" && path === "/entries") {
    statement = await deleteEntries(db, request);
  } else if (method === "DELETE" && (salary || (match && id))) {
    const { version } = await input(request, ["version"]);
    const table = match ? "savings_" + match[1] : "savings_salary";
    statement = db
      .prepare(`DELETE FROM ${table} WHERE id=? AND version=?`)
      .bind(id ?? 1, text(version));
  } else if (path === "/pending" && method === "POST") {
    statement = await postPending(db, request, today);
  } else if (salary && (method === "POST" || method === "PUT")) {
    statement = await saveSalary(db, request);
  } else if (match && (id ? method === "PUT" : method === "POST")) {
    if (match[1] === "entries")
      statement = await saveEntry(db, request, id, today);
    else if (match[1] === "rules") statement = await saveRule(db, request, id);
    else if (match[1] === "loans") statement = await saveLoan(db, request, id);
    else statement = await saveAsset(db, request, id);
  } else {
    throw new HttpError(404, "接口不存在", "not_found");
  }
  const result = await statement.run();
  if (!result.meta.changes)
    throw new HttpError(
      409,
      "记录已在其他窗口修改或删除，请重新读取后再试",
      "conflict",
    );
  return new Response(null, { status: 204 });
}
