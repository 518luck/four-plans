import { upstreamError } from "./upstream";
import { isDimension, validateDimension } from "../../shared/healthDimensions";
import {
  dreams,
  energyLevels,
  foodTags,
  fullnessLevels,
  HEALTH_TEXT_LIMIT,
  influences,
  meals,
  moods,
  sleepQualities,
  stresses,
  type HealthDetails,
  type HealthWeek,
} from "../../shared/health";
import { addDays, beijingDate } from "../../shared/planDates.mjs";
import { input } from "./auth";
import { bad, HttpError, integer, parseDate, text } from "./domain";

function recordDate(value: unknown, today: string) {
  const date = text(value);
  parseDate(date);
  if (date > today) bad("请选择今天或更早的日期");
  return date;
}

function clock(value: unknown) {
  const time = text(value);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) bad("请选择有效时间");
  return time;
}

function choice(value: unknown, options: string[], required = false) {
  const label = text(value, "");
  if (!label && !required) return "";
  if (!options.includes(label)) bad("请选择有效选项");
  return label;
}

function tags(value: unknown, options: string[]) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > options.length)
    return bad("标签无效");
  return [...new Set(value.map((item) => choice(item, options, true)))];
}

function quantity(value: unknown, label: string) {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    return bad(label + "需要填写非负整数");
  return value;
}

function note(value: unknown) {
  const content = text(value, "").trim();
  if (content.length > HEALTH_TEXT_LIMIT)
    bad(`最多填写 ${HEALTH_TEXT_LIMIT} 字`);
  return content;
}

function details(body: Record<string, unknown>, time: string): HealthDetails {
  if (isDimension(body.kind)) {
    const result = validateDimension(body.kind, body.values);
    if (result.error !== undefined) return bad(result.error);
    return { kind: body.kind, values: result.values };
  }
  switch (body.kind) {
    case "sleep": {
      const bedtime = clock(body.bedtime);
      if (bedtime === time) bad("入睡和醒来时间不能相同");
      return {
        kind: "sleep",
        bedtime,
        quality: choice(body.quality, sleepQualities),
        awakenings: quantity(body.awakenings, "夜醒次数"),
        dream: choice(body.dream, dreams),
        energy: choice(body.energy, energyLevels),
      };
    }
    case "mood":
      return {
        kind: "mood",
        mood: choice(body.mood, moods, true),
        stress: choice(body.stress, stresses),
        factors: tags(body.factors, influences),
        note: note(body.note),
      };
    case "meal": {
      const food = note(body.food);
      if (!food) bad("请填写吃了什么");
      return {
        kind: "meal",
        meal: choice(body.meal, meals, true),
        food,
        tags: tags(body.tags, foodTags),
        fullness: choice(body.fullness, fullnessLevels),
        waterMl: quantity(body.waterMl, "饮水量"),
      };
    }
    default:
      return bad("请选择记录类型");
  }
}

type DB = Pick<D1Database, "prepare">;

export async function listHealthRecords(
  db: DB,
  now: Date,
  query: URLSearchParams,
) {
  const today = beijingDate(now);
  const end = recordDate(query.get("end") ?? today, today);
  const period = query.get("period") ?? "week";
  const start =
    period === "year"
      ? end.slice(0, 4) + "-01-01"
      : period === "month"
        ? end.slice(0, 7) + "-01"
        : period === "week"
          ? addDays(end, -6)
          : bad("请选择有效周期");
  const rows = await db
    .prepare(
      "SELECT id, date, time, kind, details, version FROM health_records WHERE date BETWEEN ? AND ? ORDER BY date, time, id",
    )
    .bind(start, end)
    .all<{
      id: number;
      date: string;
      time: string;
      kind: string;
      details: string;
      version: number;
    }>();
  const records = rows.results.map(({ details, ...row }) => ({
    ...row,
    ...JSON.parse(details),
  }));
  return { end, records } satisfies HealthWeek;
}

export async function deleteHealthRecord(db: DB, request: Request, id: number) {
  const { version } = await input(request, ["version"]);
  const statement = db
    .prepare("DELETE FROM health_records WHERE id=? AND version=?")
    .bind(id, integer(version));
  return applyChange(statement);
}

export async function saveHealthRecord(
  db: DB,
  request: Request,
  now: Date,
  id?: number,
) {
  const today = beijingDate(now);
  const body = await input(request, [
    "kind",
    "values",
    "date",
    "time",
    "bedtime",
    "quality",
    "awakenings",
    "dream",
    "energy",
    "mood",
    "stress",
    "factors",
    "note",
    "meal",
    "food",
    "tags",
    "fullness",
    "waterMl",
    id ? "version" : "requestId",
  ]);
  const date = recordDate(body.date, today);
  const time = clock(body.time);
  const { kind, ...values } = details(body, time);
  const fields = [date, time, JSON.stringify(values), kind];
  if (id)
    return applyChange(
      db
        .prepare(
          "UPDATE OR IGNORE health_records SET date=?, time=?, details=?, version=version+1 WHERE kind=? AND id=? AND version=?",
        )
        .bind(...fields, id, integer(body.version)),
      kind === "sleep",
    );
  const requestId = text(body.requestId);
  if (!/^[0-9a-f]{32}$/.test(requestId)) bad("健康记录提交编号无效");
  // 优先识别同一提交的重试，其他提交仍须满足每天一条睡眠的约束。
  const statement = db
    .prepare(
      `INSERT INTO health_records(date,time,details,kind,create_request_id) VALUES(?,?,?,?,?)
       ON CONFLICT(create_request_id) DO UPDATE SET create_request_id=excluded.create_request_id
       WHERE date=excluded.date AND time=excluded.time AND details=excluded.details AND kind=excluded.kind
       ON CONFLICT DO NOTHING`,
    )
    .bind(...fields, requestId);
  return applyChange(statement, kind === "sleep");
}

async function applyChange(statement: D1PreparedStatement, sleep = false) {
  const result = await statement.run();
  if (!result.meta.changes)
    throw new HttpError(
      409,
      sleep
        ? "该日已有睡眠记录或记录已变更，请重新核对"
        : "记录已被修改或删除，请重新核对",
      "conflict",
    );
}

export async function readSelfCare(signal: AbortSignal) {
  const response = await fetch(
    "https://www.nimh.nih.gov/health/topics/caring-for-your-mental-health",
    { redirect: "manual", signal },
  ).catch((cause) => {
    throw new HttpError(502, "暂时无法读取官方资料", "source_unavailable", {
      reason: signal.aborted ? "client_aborted" : "request_failed",
      cause,
    });
  });
  if (
    response.status !== 200 ||
    response.headers.get("Content-Type")?.split(";")[0] !== "text/html"
  )
    throw new HttpError(502, "暂时无法读取官方资料", "source_unavailable", {
      ...(await upstreamError(response)),
      reason: response.status !== 200 ? "http_error" : "invalid_media",
    });
  return new Response(response.body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
