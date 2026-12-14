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

export async function healthRoute(
  request: Request,
  db: Pick<D1Database, "prepare">,
  now: Date,
  url: URL,
) {
  const today = beijingDate(now);
  const path = url.pathname.slice("/api/health-records".length);
  const { method } = request;
  if (!path && method === "GET") {
    const end = recordDate(url.searchParams.get("end") ?? today, today);
    const period = url.searchParams.get("period") ?? "week";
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
    return Response.json({ end, records } satisfies HealthWeek);
  }

  const match = /^\/([1-9]\d*)$/.exec(path);
  const id = match && integer(Number(match[1]));
  let statement: D1PreparedStatement;
  let sleep = false;
  if (id && method === "DELETE") {
    const { version } = await input(request, ["version"]);
    statement = db
      .prepare("DELETE FROM health_records WHERE id=? AND version=?")
      .bind(id, integer(version));
  } else if ((!path && method === "POST") || (id && method === "PUT")) {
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
      ...(id ? ["version"] : []),
    ]);
    const date = recordDate(body.date, today);
    const time = clock(body.time);
    const { kind, ...values } = details(body, time);
    sleep = kind === "sleep";
    const fields = [date, time, JSON.stringify(values), kind];
    statement = id
      ? db
          .prepare(
            "UPDATE OR IGNORE health_records SET date=?, time=?, details=?, version=version+1 WHERE kind=? AND id=? AND version=?",
          )
          .bind(...fields, id, integer(body.version))
      : db
          .prepare(
            "INSERT INTO health_records(date,time,details,kind) VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
          )
          .bind(...fields);
  } else throw new HttpError(404, "接口不存在", "not_found");
  const result = await statement.run();
  if (!result.meta.changes)
    throw new HttpError(
      409,
      sleep
        ? "该日已有睡眠记录或记录已变更，请重新核对"
        : "记录已被修改或删除，请重新核对",
      "conflict",
    );
  return new Response(null, { status: 204 });
}

// 只读取目录中固定的出版物，不转发用户的请求头或查询参数。
export async function readHealthSource(id: string, signal: AbortSignal) {
  if (id !== "handbook" && id !== "self-care")
    throw new HttpError(404, "没有这份资料", "not_found");
  const pdf = id === "handbook";
  const url = pdf
    ? "https://www.nhc.gov.cn/xcs/c100122/202405/f251e896a50a49ff8c632b4b3da93126/files/1734001844015_12363.pdf"
    : "https://www.nimh.nih.gov/health/topics/caring-for-your-mental-health";
  const response = await fetch(url, {
    redirect: "manual",
    signal,
  }).catch(() => null);
  const type = response?.headers.get("Content-Type")?.split(";")[0];
  if (
    response?.status !== 200 ||
    type !== (pdf ? "application/pdf" : "text/html")
  )
    throw new HttpError(502, "暂时无法读取官方资料", "source_unavailable");
  return new Response(response.body, {
    headers: {
      "Content-Type": pdf ? "application/pdf" : "text/plain; charset=utf-8",
    },
  });
}
