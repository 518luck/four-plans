import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { integer } from "../domain";
import { input } from "../auth";
import {
  checkInRecurringPlan,
  createRecurringPlan,
  deleteRecurringPlan,
  generateRecurringTasks,
  getRecurringHistory,
  restoreRecurringPlan,
  setRecurringShelved,
  saveRecurringCutoffTime,
  updateRecurringPlan,
} from "../recurringTasks";

export const recurringRoutes = new Hono<ApiEnv>();

recurringRoutes.post("/recurring", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["title", "notes", "start", "end"]);
  return c.json(await createRecurringPlan(db, now, body), 201);
});

recurringRoutes.patch("/recurring/:id{[a-f0-9]{24}}", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["version", "title", "notes", "end"]);
  return c.json(await updateRecurringPlan(db, now, c.req.param("id"), body));
});

recurringRoutes.delete("/recurring/:id{[a-f0-9]{24}}", async (c) => {
  const body = await input(c.req.raw, ["version"]);
  await deleteRecurringPlan(c.var.db, c.req.param("id"), integer(body.version));
  return c.body(null, 204);
});

recurringRoutes.on(
  ["POST", "DELETE"],
  "/recurring/:id{[a-f0-9]{24}}/shelve",
  async (c) => {
    const { db, now } = c.var;
    const request = c.req.raw;
    const version = integer((await input(request, ["version"])).version);
    await setRecurringShelved(
      db,
      now,
      c.req.param("id"),
      version,
      request.method === "POST",
    );
    return c.body(null, 204);
  },
);

recurringRoutes.post("/recurring/:id{[a-f0-9]{24}}/restore", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["version", "start", "end"]);
  await restoreRecurringPlan(db, now, c.req.param("id"), body);
  return c.body(null, 204);
});

recurringRoutes.get("/recurring/:id{[a-f0-9]{24}}/records", async (c) => {
  const { db, now } = c.var;
  await generateRecurringTasks(db, now);
  return c.json(await getRecurringHistory(db, c.req.param("id"), now));
});

recurringRoutes.post("/recurring/:id{[a-f0-9]{24}}/checkin", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["date", "done"]);
  return c.json(await checkInRecurringPlan(db, now, c.req.param("id"), body));
});

recurringRoutes.delete("/trash/recurring/:id{[a-f0-9]{24}}", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["version"]);
  await deleteRecurringPlan(db, c.req.param("id"), integer(body.version), now);
  return c.body(null, 204);
});

recurringRoutes.put("/settings/recurring-cutoff", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, ["cutoffTime"]);
  return c.json(await saveRecurringCutoffTime(db, body.cutoffTime, stamp));
});
