import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { input } from "../auth";
import {
  listAiChatRoles,
  saveAiChatRole,
  setAiChatRoleEnabled,
} from "../aiChatRoles";
import { listChatTools, updateChatTool } from "../chatTools";

export const chatSettingsRoutes = new Hono<ApiEnv>();

chatSettingsRoutes.get("/tools", async (c) =>
  c.json({ tools: await listChatTools(c.var.db) }),
);

chatSettingsRoutes.patch("/tools", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, [
    "name",
    "prompt",
    "mode",
    "providerId",
    "model",
    "label",
    "description",
    "parameters",
  ]);
  return c.json({ tools: await updateChatTool(db, body, stamp) });
});

chatSettingsRoutes.get("/roles", async (c) =>
  c.json(await listAiChatRoles(c.var.db)),
);

chatSettingsRoutes.post("/roles", async (c) => {
  const body = await input(
    c.req.raw,
    ["name", "description", "instructions"],
    32 * 1024,
  );
  return c.json(await saveAiChatRole(c.var.db, body), 201);
});

chatSettingsRoutes.patch("/roles/:id{[a-z0-9_]+}", async (c) => {
  const { enabled } = await input(c.req.raw, ["enabled"]);
  return c.json(
    await setAiChatRoleEnabled(c.var.db, c.req.param("id"), enabled),
  );
});

chatSettingsRoutes.put("/roles/:id{[a-z0-9_]+}", async (c) => {
  const body = await input(
    c.req.raw,
    ["name", "description", "instructions"],
    32 * 1024,
  );
  return c.json(await saveAiChatRole(c.var.db, body, c.req.param("id")));
});
