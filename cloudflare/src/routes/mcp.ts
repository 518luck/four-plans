import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { input } from "../auth";
import { mcpConfigMaxBytes } from "../../../shared/mcpConfig.mjs";
import { loadMcpConfig, readMcpConfig, saveMcpConfig } from "../mcpConfig";
import { discoverMcpTools } from "../mcpTools";
import { HttpError } from "../domain";
import {
  clearMcpOAuth,
  completeMcpOAuth,
  McpOAuthError,
  mcpOAuthStatuses,
  resolveUserId,
  startMcpOAuth,
  type McpOAuthEnv,
} from "../mcpOAuth";

async function readConfig(request: Request) {
  return readMcpConfig(
    await input(request, ["mcpServers", "$schema"], mcpConfigMaxBytes),
  );
}

export const mcpRoutes = new Hono<ApiEnv>();

mcpRoutes.get("/", async (c) => c.json(await loadMcpConfig(c.var.db)));

mcpRoutes.put("/", async (c) => {
  const { db, stamp } = c.var;
  const previous = await loadMcpConfig(db);
  const config = await readConfig(c.req.raw);
  const saved = await saveMcpConfig(db, config, stamp);
  const userId = await resolveUserId(db, c.var.username);
  for (const name of new Set([
    ...Object.keys(previous.mcpServers),
    ...Object.keys(config.mcpServers),
  ])) {
    const before = previous.mcpServers[name];
    const after = config.mcpServers[name];
    const beforeOAuth = before && "url" in before && before.auth === "oauth";
    const afterOAuth = after && "url" in after && after.auth === "oauth";
    if (!beforeOAuth && !afterOAuth) continue;
    const same = beforeOAuth && afterOAuth && before.url === after.url;
    if (!same) await clearMcpOAuth(db, userId, name);
  }
  return c.json(saved);
});

mcpRoutes.post("/discover", async (c) => {
  const request = c.req.raw;
  const config = await readConfig(request);
  const userId = await resolveUserId(c.var.db, c.var.username);
  return c.json(
    await discoverMcpTools(config, request.signal, {
      db: c.var.db,
      userId,
      openArtifactsOrigin: c.env.OPEN_ARTIFACTS_ORIGIN,
    }),
  );
});

function oauthHttp(error: unknown): never {
  if (error instanceof HttpError) throw error;
  if (error instanceof McpOAuthError)
    throw new HttpError(error.status, error.message, error.code, {
      cause: error,
      secrets: error.secrets,
    });
  throw error;
}

mcpRoutes.get("/oauth", async (c) => {
  const { db } = c.var;
  const userId = await resolveUserId(db, c.var.username);
  const config = await loadMcpConfig(db);
  return c.json({
    servers: await mcpOAuthStatuses(
      db,
      c.env as McpOAuthEnv,
      userId,
      config,
      new URL(c.req.url).origin,
    ),
  });
});

mcpRoutes.post("/oauth/start", async (c) => {
  const { db } = c.var;
  const body = await input(c.req.raw, ["server", "returnTo"], 4096);
  const serverName = typeof body.server === "string" ? body.server.trim() : "";
  if (!serverName)
    throw new HttpError(400, "请选择要授权的 MCP 服务", "invalid");
  const config = await loadMcpConfig(db);
  const server = config.mcpServers[serverName];
  if (!server || !("url" in server))
    throw new HttpError(404, "MCP 服务不存在", "not_found");
  if (server.auth !== "oauth")
    throw new HttpError(400, "该 MCP 服务未启用 OAuth 授权", "invalid");
  const userId = await resolveUserId(db, c.var.username);
  try {
    return c.json(
      await startMcpOAuth({
        db,
        env: c.env as McpOAuthEnv,
        userId,
        serverName,
        server,
        requestOrigin: new URL(c.req.url).origin,
        returnTo: body.returnTo,
        signal: c.req.raw.signal,
        now: () => c.var.now,
      }),
    );
  } catch (error) {
    oauthHttp(error);
  }
});

mcpRoutes.get("/oauth/callback", async (c) => {
  const { db } = c.var;
  const userId = await resolveUserId(db, c.var.username);
  const query = c.req.query();
  let result;
  try {
    result = await completeMcpOAuth({
      db,
      env: c.env as McpOAuthEnv,
      userId,
      query,
      requestOrigin: new URL(c.req.url).origin,
      signal: c.req.raw.signal,
      now: () => c.var.now,
    });
  } catch (error) {
    oauthHttp(error);
  }
  return new Response(null, {
    status: 302,
    headers: { Location: result.returnTo },
  });
});
