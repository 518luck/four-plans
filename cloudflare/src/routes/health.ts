import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { HttpError, integer } from "../domain";
import {
  listHealthRecords,
  saveHealthRecord,
  deleteHealthRecord,
  readSelfCare,
} from "../health";
import { healthNews, healthArticles, healthArticle } from "../healthNews";
import healthBooks from "#health-books";

export const healthRoutes = new Hono<ApiEnv>();

healthRoutes.get("/", async (c) => {
  const { db, now } = c.var;
  const query = new URL(c.req.url).searchParams;
  return c.json(await listHealthRecords(db, now, query));
});

healthRoutes.post("/", async (c) => {
  const { db, now } = c.var;
  await saveHealthRecord(db, c.req.raw, now);
  return c.body(null, 204);
});

healthRoutes.put("/:id{[1-9][0-9]*}", async (c) => {
  const { db, now } = c.var;
  await saveHealthRecord(
    db,
    c.req.raw,
    now,
    integer(Number(c.req.param("id"))),
  );
  return c.body(null, 204);
});

healthRoutes.delete("/:id{[1-9][0-9]*}", async (c) => {
  await deleteHealthRecord(
    c.var.db,
    c.req.raw,
    integer(Number(c.req.param("id"))),
  );
  return c.body(null, 204);
});

export const healthReadingRoutes = new Hono<ApiEnv>();

healthReadingRoutes.get("/latest", async (c) => {
  const { db, now } = c.var;
  return c.json(await healthNews(db, now, c.executionCtx));
});

healthReadingRoutes.get("/articles", async (c) => {
  const group = c.req.query("category");
  const page = Number(c.req.query("page") ?? 0);
  if (!group || !Number.isSafeInteger(page) || page < 0)
    throw new HttpError(400, "请选择分类和页码", "validation");
  return c.json(await healthArticles(c.var.db, group, page));
});

healthReadingRoutes.get("/articles/:id{[0-9]+}", async (c) => {
  const id = Number(c.req.param("id"));
  const content = Number.isSafeInteger(id)
    ? await healthArticle(c.var.db, id)
    : null;
  if (!content) throw new HttpError(404, "文章不存在", "not_found");
  return c.json(content);
});

healthReadingRoutes.get("/library", (c) => c.json(healthBooks));

healthReadingRoutes.get("/self-care", (c) => readSelfCare(c.req.raw.signal));
