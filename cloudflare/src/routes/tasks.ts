import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { integer } from "../domain";
import {
  createTask,
  updateTask,
  trashTask,
  purgeTrashTask,
  restoreReviewTask,
  shelveTask,
} from "../tasks";
import { input } from "../auth";

export const taskRoutes = new Hono<ApiEnv>();

taskRoutes.post("/tasks", async (c) => {
  const { db, stamp } = c.var;
  return c.json(await createTask(db, c.req.raw, stamp), 201);
});

taskRoutes.patch("/tasks/:id{[a-f0-9]{24}}", async (c) => {
  const { db, now } = c.var;
  return c.json(await updateTask(db, c.req.param("id"), c.req.raw, now));
});

taskRoutes.delete("/tasks/:id{[a-f0-9]{24}}", async (c) => {
  const { db, stamp } = c.var;
  await trashTask(db, c.req.param("id"), c.req.raw, stamp);
  return c.body(null, 204);
});

taskRoutes.post("/tasks/:id{[a-f0-9]{24}}/shelve", async (c) => {
  const { db, stamp } = c.var;
  const version = integer((await input(c.req.raw, ["version"])).version);
  await shelveTask(db, c.req.param("id"), version, stamp);
  return c.body(null, 204);
});

for (const box of ["trash", "shelved"] as const) {
  taskRoutes.patch(`/${box}/:id{[a-f0-9]{24}}`, async (c) => {
    const { db, now } = c.var;
    return c.json(await updateTask(db, c.req.param("id"), c.req.raw, now, box));
  });

  taskRoutes.post(`/${box}/:id{[a-f0-9]{24}}/restore`, async (c) => {
    const { db, now } = c.var;
    await restoreReviewTask(db, c.req.param("id"), c.req.raw, now, box);
    return c.body(null, 204);
  });
}

taskRoutes.delete("/trash/:id{[a-f0-9]{24}}", async (c) => {
  const { db, now } = c.var;
  await purgeTrashTask(db, c.req.param("id"), c.req.raw, now);
  return c.body(null, 204);
});
