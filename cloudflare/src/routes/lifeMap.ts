import { Hono } from "hono";
import { type ApiEnv, positiveId } from "../http";
import { readAlmanac } from "../almanac";
import { holidaySchedule } from "../holidaySchedule";
import {
  saveFestival,
  deleteFestival,
  savePlace,
  deletePlace,
  deleteLifeMapFlag,
  loadLifeMap,
  saveLifeMapFlag,
} from "../lifeMap";
import { beijingDate } from "../../../shared/planDates.mjs";
import { HttpError, bad, integer } from "../domain";
import { input } from "../auth";

export const lifeMapRoutes = new Hono<ApiEnv>();

lifeMapRoutes.get("/", async (c) => c.json(await loadLifeMap(c.var.db)));

lifeMapRoutes.get("/almanac", async (c) => c.json(await readAlmanac(c.var.db)));

lifeMapRoutes.get("/holidays", async (c) => {
  const value = c.req.query("year") ?? "";
  if (!/^\d{4}$/.test(value)) bad("请选择有效年份");
  const year = Number(value);
  if (year < 2008 || year > Number(beijingDate(c.var.now).slice(0, 4)) + 1)
    return c.json(null);
  try {
    const schedule = await holidaySchedule(year);
    const response = c.json(schedule);
    if (schedule)
      response.headers.set("Cache-Control", "private, max-age=21600");
    return response;
  } catch (cause) {
    if (cause instanceof HttpError) throw cause;
    throw new HttpError(502, "暂时无法核实放假调休安排", "unverified", {
      cause,
    });
  }
});

lifeMapRoutes.post("/festivals", async (c) =>
  c.json(await saveFestival(c.var.db, c.req.raw), 201),
);

lifeMapRoutes.put("/festivals/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "节日");
  return c.json(await saveFestival(c.var.db, c.req.raw, id));
});

lifeMapRoutes.delete("/festivals/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "节日");
  const { version } = await input(c.req.raw, ["version"]);
  await deleteFestival(c.var.db, id, integer(version));
  return c.body(null, 204);
});

lifeMapRoutes.post("/places", async (c) =>
  c.json(await savePlace(c.var.db, c.req.raw), 201),
);

lifeMapRoutes.put("/places/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "地点");
  return c.json(await savePlace(c.var.db, c.req.raw, id));
});

lifeMapRoutes.delete("/places/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "地点");
  const { version } = await input(c.req.raw, ["version"]);
  await deletePlace(c.var.db, id, integer(version));
  return c.body(null, 204);
});

lifeMapRoutes.post("/flags", async (c) => {
  const { db, now } = c.var;
  return c.json(await saveLifeMapFlag(db, c.req.raw, now), 201);
});

lifeMapRoutes.patch("/flags/:id{[0-9]+}", async (c) => {
  const { db, now } = c.var;
  const id = positiveId(c.req.param("id"), "小旗");
  return c.json(await saveLifeMapFlag(db, c.req.raw, now, id));
});

lifeMapRoutes.delete("/flags/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "小旗");
  const { version } = await input(c.req.raw, ["version"]);
  await deleteLifeMapFlag(c.var.db, id, integer(version));
  return c.body(null, 204);
});
