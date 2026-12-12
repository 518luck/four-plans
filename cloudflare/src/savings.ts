import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  SAVINGS_MAX_CENTS,
  SAVINGS_NAME_LIMIT,
  SAVINGS_NOTE_LIMIT,
  type SavingsAsset,
  type SavingsEntry,
  type SavingsSalary,
  type SavingsState,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mjs";
import { input, randomToken } from "./auth";
import { bad, HttpError, parseDate, text } from "./domain";

type DB = Pick<D1Database, "prepare">;

async function loadSavings(
  db: DB,
  month: string,
  today: string,
): Promise<SavingsState> {
  const start = `${month}-01`;
  parseDate(start);
  if (start > today) bad("请选择本月或更早的月份");
  const [entries, assets, salary] = await Promise.all([
    db
      .prepare(
        `SELECT id, date, kind, category, note, amount_cents AS amountCents, version
       FROM savings_entries WHERE date BETWEEN ? AND ?
       ORDER BY date DESC, id DESC`,
      )
      .bind(start, month === today.slice(0, 7) ? today : `${month}-31`)
      .all<SavingsEntry>(),
    db
      .prepare(
        `SELECT id, name, kind, amount_cents AS amountCents, version
       FROM savings_assets ORDER BY kind, id DESC`,
      )
      .all<SavingsAsset>(),
    db
      .prepare(
        "SELECT amount_cents AS amountCents, payday, version FROM savings_salary",
      )
      .first<SavingsSalary>(),
  ]);
  return { month, entries: entries.results, assets: assets.results, salary };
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

  const match = /^\/(entries|assets)(?:\/([1-9]\d*))?$/.exec(path);
  const id = match?.[2] ? Number(match[2]) : undefined;
  const salary = path === "/salary";
  const { method } = request;
  let statement: D1PreparedStatement;
  if (method === "DELETE" && (salary || (match && id))) {
    const { version } = await input(request, ["version"]);
    const table = salary
      ? "savings_salary"
      : match?.[1] === "entries"
        ? "savings_entries"
        : "savings_assets";
    statement = db
      .prepare(`DELETE FROM ${table} WHERE id=? AND version=?`)
      .bind(id ?? 1, text(version));
  } else if (salary && (method === "POST" || method === "PUT")) {
    statement = await saveSalary(db, request);
  } else if (match && (id ? method === "PUT" : method === "POST")) {
    statement =
      match[1] === "entries"
        ? await saveEntry(db, request, id, today)
        : await saveAsset(db, request, id);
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
