import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { input } from "../auth";
import {
  deleteLlmProvider,
  fetchAiModels,
  loadLlmProviders,
  resolveLlmConnection,
  saveLlmProvider,
  testLlmProvider,
  toPublicLlmProvider,
} from "../llm";

export const providerRoutes = new Hono<ApiEnv>();

providerRoutes.get("/", async (c) =>
  c.json({
    providers: (await loadLlmProviders(c.var.db)).map(toPublicLlmProvider),
  }),
);

providerRoutes.put("/", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(
    c.req.raw,
    [
      "id",
      "name",
      "protocol",
      "baseUrl",
      "defaultModel",
      "models",
      "apiKey",
      "headers",
      "extraBody",
      "clearApiKey",
    ],
    1024 * 1024,
  );
  return c.json(await saveLlmProvider(db, body, stamp));
});

providerRoutes.delete("/:id{[a-zA-Z0-9_-]+}", async (c) => {
  const providers = await deleteLlmProvider(c.var.db, c.req.param("id"));
  return c.json({ providers: providers.map(toPublicLlmProvider) });
});

providerRoutes.post("/models", async (c) => {
  const body = await input(c.req.raw, [
    "providerId",
    "protocol",
    "baseUrl",
    "apiKey",
    "headers",
  ]);
  return c.json(await fetchAiModels(c.var.db, body));
});

providerRoutes.post("/test", async (c) => {
  const body = await input(
    c.req.raw,
    [
      "providerId",
      "protocol",
      "baseUrl",
      "model",
      "apiKey",
      "headers",
      "extraBody",
    ],
    128 * 1024,
  );
  const reply = await testLlmProvider(
    await resolveLlmConnection(c.var.db, body),
  );
  return c.json({ status: "ok", reply });
});
