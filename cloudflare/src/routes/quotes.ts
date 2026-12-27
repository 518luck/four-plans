import { upstreamError, upstreamDetails } from "../upstream";
import { Hono } from "hono";
import type { ApiEnv, DB, Env } from "../http";
import { beijingDate } from "../../../shared/planDates.mjs";
import { bad, HttpError, text } from "../domain";
import { input, readBoundedJson } from "../auth";

function normalizeQuote(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

async function quote(
  db: DB,
  env: Env,
  now: Date,
  previous?: string,
): Promise<Response> {
  const date = beijingDate(now);
  const cached = () =>
    db
      .prepare(
        "SELECT date,text,author,source FROM daily_quotes WHERE date=? AND fallback=0",
      )
      .bind(date)
      .first();
  if (previous === undefined) {
    const saved = await cached();
    if (saved) return Response.json(saved);
  }
  let quoteText: string;
  let author: string;
  let upstreamStatus: number | undefined;
  const unavailable = "暂时无法获取每日鼓励语，请稍后重试";
  try {
    const response = await fetch(
      env.QUOTE_URL ||
        "https://api.vsaa.cn/api/quote/index.php?type=%E9%BC%93%E5%8A%B1",
      { signal: AbortSignal.timeout(3000) },
    );
    upstreamStatus = response.status;
    if (!response.ok)
      throw new HttpError(502, unavailable, "quote_unavailable", {
        ...(await upstreamError(response)),
        reason: "http_error",
      });
    const body = (await readBoundedJson(response)) as {
      text?: unknown[];
      author?: unknown[];
    };
    quoteText =
      Array.isArray(body?.text) && typeof body.text[0] === "string"
        ? normalizeQuote(body.text[0])
        : "";
    if (!quoteText || [...quoteText].length > 160)
      throw new HttpError(502, unavailable, "quote_unavailable", {
        ...upstreamDetails(response, body),
        reason: "invalid_quote",
      });
    author =
      Array.isArray(body.author) &&
      typeof body.author[0] === "string" &&
      [...body.author[0]].length <= 80
        ? body.author[0].trim()
        : "";
  } catch (cause) {
    if (cause instanceof HttpError && cause.code === "quote_unavailable")
      throw cause;
    throw new HttpError(502, unavailable, "quote_unavailable", {
      upstreamStatus,
      cause,
      reason: upstreamStatus === undefined ? "request_failed" : undefined,
    });
  }
  if (quoteText === previous)
    throw new HttpError(409, "暂时没有新的鼓励语", "quote_unchanged");

  const written = await db
    .prepare(
      `INSERT INTO daily_quotes(date,text,author,source,fallback) VALUES(?,?,?,'万象语录',0)
       ON CONFLICT(date) DO UPDATE SET text=excluded.text, author=excluded.author,
         source=excluded.source, fallback=0 WHERE daily_quotes.fallback=1 OR ?
       RETURNING date,text,author,source`,
    )
    .bind(date, quoteText, author, Number(previous !== undefined))
    .first();
  return Response.json(written ?? (await cached()));
}

export const quoteRoutes = new Hono<ApiEnv>();

quoteRoutes.get("/", (c) => {
  const { db, now } = c.var;
  return quote(db, c.env, now);
});

quoteRoutes.post("/", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["text"], 2048);
  const previous = normalizeQuote(text(body.text));
  if (!previous || [...previous].length > 160) bad("当前语录无效");
  return quote(db, c.env, now, previous);
});
