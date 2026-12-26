import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { input } from "../auth";
import { text } from "../domain";
import {
  addAdviceFavorite,
  deleteAdviceFavorite,
  generateQuitAdvice,
} from "../quitAdvice";
import { pickQuitWarnings, proxyQuitWarningImage } from "../quitWarnings";
import {
  loadQuitCoachState,
  rescue,
  updateEpisode,
  resetQuitCoachMemory,
} from "../quitCoach";
import {
  loadQuitState,
  resetQuitState,
  saveQuitProfile,
  createQuitEvent,
  deleteQuitEvent,
} from "../quit";

export const quitRoutes = new Hono<ApiEnv>();

quitRoutes.get("/", async (c) => {
  const { db, now } = c.var;
  return c.json(await loadQuitState(db, now));
});

quitRoutes.delete("/", async (c) => {
  const { db, now } = c.var;
  return c.json(await resetQuitState(db, now));
});

quitRoutes.put("/profile", async (c) => {
  const { db, now } = c.var;
  return c.json(await saveQuitProfile(db, c.req.raw, now));
});

quitRoutes.post("/events", async (c) => {
  const { db, now } = c.var;
  return c.json(await createQuitEvent(db, c.req.raw, now), 201);
});

quitRoutes.delete("/events/:id{[a-f0-9]{24}}", async (c) => {
  const { db, now } = c.var;
  return c.json(await deleteQuitEvent(db, c.req.param("id"), now));
});

quitRoutes.post("/advice", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["excludeText"]);
  const excludeText = text(body.excludeText, "").trim();
  c.set("failureEvent", "quit.advice_failed");
  return c.json(await generateQuitAdvice(db, now, excludeText));
});

quitRoutes.post("/advice/favorites", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, ["text", "category", "source"]);
  const favorites = await addAdviceFavorite(db, body, stamp);
  return c.json({ favorites }, 201);
});

quitRoutes.delete("/advice/favorites/:id{[a-f0-9]{24}}", async (c) => {
  const favorites = await deleteAdviceFavorite(c.var.db, c.req.param("id"));
  return c.json({ favorites });
});

quitRoutes.get("/warnings", async (c) => {
  const mode = c.req.query("mode") === "recovery" ? "recovery" : "warning";
  const limitParam = Number(c.req.query("limit") || "4");
  const excludeParam = c.req.query("exclude") || "";
  const excludeIds = excludeParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return c.json(
    await pickQuitWarnings({
      mode,
      limit: Number.isFinite(limitParam) ? limitParam : 4,
      excludeIds,
    }),
  );
});

quitRoutes.get("/warning-image", (c) =>
  proxyQuitWarningImage(c.req.query("url") ?? null),
);

quitRoutes.get("/coach", async (c) => {
  const { db, now } = c.var;
  return c.json(await loadQuitCoachState(db, now));
});

quitRoutes.post("/coach/episodes", (c) => {
  const { db, now } = c.var;
  return rescue(db, now, c.req.raw);
});

quitRoutes.patch("/coach/episodes/:id{[a-f0-9]{24}}", async (c) => {
  const { db, now } = c.var;
  return c.json(await updateEpisode(db, now, c.req.raw, c.req.param("id")));
});

quitRoutes.delete("/coach/memory", async (c) => {
  const { db, now } = c.var;
  await db.batch(resetQuitCoachMemory(db, now.getTime()));
  return c.json(await loadQuitCoachState(db, now));
});
