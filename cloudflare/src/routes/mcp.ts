import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { input } from "../auth";
import { mcpConfigMaxBytes } from "../../../shared/mcpConfig.mjs";
import { loadMcpConfig, readMcpConfig, saveMcpConfig } from "../mcpConfig";
import { discoverMcpTools } from "../mcpTools";

async function readConfig(request: Request) {
  return readMcpConfig(
    await input(request, ["mcpServers", "$schema"], mcpConfigMaxBytes),
  );
}

export const mcpRoutes = new Hono<ApiEnv>();

mcpRoutes.get("/", async (c) => c.json(await loadMcpConfig(c.var.db)));

mcpRoutes.put("/", async (c) => {
  const { db, stamp } = c.var;
  const config = await readConfig(c.req.raw);
  return c.json(await saveMcpConfig(db, config, stamp));
});

mcpRoutes.post("/discover", async (c) => {
  const request = c.req.raw;
  const config = await readConfig(request);
  return c.json(await discoverMcpTools(config, request.signal));
});
