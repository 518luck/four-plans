import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { text, boolean } from "../domain";
import { input } from "../auth";
import {
  loadAdviceSettings,
  requestAdviceWithBinding,
  saveAdviceSettings,
} from "../quitAdvice";

export const adviceRoutes = new Hono<ApiEnv>();

adviceRoutes.get("/", async (c) => c.json(await loadAdviceSettings(c.var.db)));

adviceRoutes.put("/", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, ["enabled", "providerId", "model"]);
  return c.json(
    await saveAdviceSettings(
      db,
      {
        enabled: boolean(body.enabled),
        providerId: text(body.providerId, "").trim(),
        model: text(body.model, "").trim(),
      },
      stamp,
    ),
  );
});

adviceRoutes.post("/test", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["providerId", "model"]);
  const current = await loadAdviceSettings(db);
  const providerId = text(body.providerId, current.providerId).trim();
  const model = text(
    body.model,
    providerId === current.providerId ? current.model : "",
  ).trim();
  const advice = await requestAdviceWithBinding(db, now, {
    providerId,
    model,
  });
  return c.json({ status: "ok", advice });
});
