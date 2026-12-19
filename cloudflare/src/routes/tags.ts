import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { HttpError, bad } from "../domain";
import { input } from "../auth";
import { createTag, deleteTags, updateTag } from "../tags";

export const tagRoutes = new Hono<ApiEnv>();

tagRoutes.post("/", async (c) => {
  const { db, stamp } = c.var;
  return c.json(await createTag(db, c.req.raw, stamp), 201);
});

tagRoutes.delete("/", async (c) => {
  const { ids } = await input(c.req.raw, ["ids"], 1024 * 1024);
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.some((id) => typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id))
  )
    return bad("请选择要删除的标签");
  await deleteTags(c.var.db, ids);
  return c.body(null, 204);
});

tagRoutes.patch("/:id{[a-f0-9]{24}}", async (c) =>
  c.json(await updateTag(c.var.db, c.req.param("id"), c.req.raw)),
);

tagRoutes.delete("/:id{[a-f0-9]{24}}", async (c) => {
  if (!(await deleteTags(c.var.db, [c.req.param("id")])))
    throw new HttpError(404, "标签不存在", "not_found");
  return c.body(null, 204);
});
