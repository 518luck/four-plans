import { upstreamError, upstreamDetails } from "../upstream";
import { Hono } from "hono";
import { httpErrorFields, type ApiEnv, type DB, type Env } from "../http";
import { logger } from "../../../shared/logger";
import type { DailyQuote } from "../../../shared/contracts";
import { beijingDate, inclusiveDays } from "../../../shared/planDates.mjs";
import { bad, HttpError, text, type Row } from "../domain";
import { input, readBoundedJson } from "../auth";

const defaultQuotes = [
  "每天向前一点，也是一种坚持。",
  "把今天能做的一步，认真做好。",
  "不必一次走很远，今天开始就很好。",
  "允许自己慢一点，也记得继续前行。",
  "每一次小小的完成，都在积累力量。",
];

async function quote(
  db: DB,
  env: Env,
  now: Date,
  previous?: string,
): Promise<Response> {
  const date = beijingDate(now);
  if (previous === undefined) {
    const saved = await db
      .prepare("SELECT * FROM daily_quotes WHERE date=?")
      .bind(date)
      .first<Row>();
    if (saved) return Response.json({ ...saved, fallback: !!saved.fallback });
  }
  const fallbackIndex =
    inclusiveDays(date.slice(0, 4) + "-01-01", date) % defaultQuotes.length;
  const previousFallbackIndex = defaultQuotes.findIndex(
    (text) => text === previous,
  );
  const q: DailyQuote = {
    date,
    text: defaultQuotes[
      previousFallbackIndex < 0
        ? fallbackIndex
        : (previousFallbackIndex + 1) % defaultQuotes.length
    ],
    author: "",
    source: "内置文案",
    fallback: true,
  };
  try {
    const response = await fetch(
      env.QUOTE_URL ||
        "https://api.vsaa.cn/api/quote/index.php?type=%E9%BC%93%E5%8A%B1",
      { signal: AbortSignal.timeout(3000) },
    );
    if (!response.ok)
      throw new HttpError(502, "语录服务不可用", "quote_unavailable", {
        ...(await upstreamError(response)),
        reason: "http_error",
      });
    const body = (await readBoundedJson(response)) as {
      text?: unknown[];
      author?: unknown[];
    };
    const value =
      typeof body?.text?.[0] === "string"
        ? body.text[0].trim().replace(/\s+/g, " ")
        : "";
    if (!value || [...value].length > 160)
      throw new HttpError(502, "语录内容无效", "quote_unavailable", {
        ...upstreamDetails(response, body),
        reason: "invalid_quote",
      });
    if (value !== previous) {
      q.text = value;
      q.author =
        typeof body.author?.[0] === "string" && [...body.author[0]].length <= 80
          ? body.author[0].trim()
          : "";
      q.source = "万象语录";
      q.fallback = false;
    }
  } catch (error) {
    logger.warn({
      event: "quote.fetch_failed",
      date,
      ...httpErrorFields(error),
    });
  }
  const written = await db
    .prepare(
      `INSERT INTO daily_quotes(date,text,author,source,fallback) VALUES(?,?,?,?,?)
       ON CONFLICT(date) DO UPDATE SET text=excluded.text, author=excluded.author,
         source=excluded.source, fallback=excluded.fallback WHERE ?
       RETURNING *`,
    )
    .bind(
      date,
      q.text,
      q.author,
      q.source,
      Number(q.fallback),
      Number(previous !== undefined),
    )
    .first<Row>();
  const winner =
    written ??
    (await db
      .prepare("SELECT * FROM daily_quotes WHERE date=?")
      .bind(date)
      .first<Row>());
  return Response.json(winner ? { ...winner, fallback: !!winner.fallback } : q);
}

export const quoteRoutes = new Hono<ApiEnv>();

quoteRoutes.get("/", (c) => {
  const { db, now } = c.var;
  return quote(db, c.env, now);
});

quoteRoutes.post("/", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["text"], 2048);
  const previous = text(body.text);
  if (!previous || [...previous].length > 160) bad("当前语录无效");
  return quote(db, c.env, now, previous);
});
