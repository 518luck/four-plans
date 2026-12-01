import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { applyMigration, fixture } from "./fixture.mjs";

const sql = await readFile(
  new URL(
    "../migrations/0011_migrate_quit_advice_provider.sql",
    import.meta.url,
  ),
  "utf8",
);
const stamp = "2026-10-13T01:00:00.000Z";

async function seed(db, entries) {
  await db.batch(
    Object.entries(entries).map(([key, value]) =>
      db
        .prepare(
          "INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)",
        )
        .bind(key, value, stamp),
    ),
  );
}

async function settings(db) {
  const { results } = await db
    .prepare("SELECT * FROM settings ORDER BY key")
    .all();
  return Object.fromEntries(results.map(({ key, value }) => [key, value]));
}

test("an enabled legacy advice connection becomes a working shared provider and binding", async (t) => {
  let outbound;
  const f = await fixture(t, {
    outboundService: async (request) => {
      outbound = {
        url: request.url,
        key: request.headers.get("x-api-key"),
        body: await request.json(),
      };
      return Response.json({
        content: [{ type: "text", text: "喝口水，稍作休息。" }],
      });
    },
  });
  await f.setup();
  const model = "custom/model:v1";
  const apiKey = 'fixture-"key"';
  await seed(f.db, {
    quit_ai_enabled: "true",
    quit_ai_protocol: "anthropic",
    quit_ai_base_url: "https://advice.local.test/v1",
    quit_ai_model: model,
    quit_ai_api_key: apiKey,
  });
  await applyMigration(f.db, sql);

  const rows = await settings(f.db);
  assert.deepEqual(
    Object.keys(rows).filter((k) => k.startsWith("quit_ai_")),
    [],
  );
  const [provider] = JSON.parse(rows.llm_providers);
  assert.match(provider.id, /^[a-f0-9]{32}$/);
  assert.deepEqual(provider, {
    id: provider.id,
    name: "戒烟劝告供应商",
    protocol: "anthropic",
    baseUrl: "https://advice.local.test/v1",
    defaultModel: model,
    models: [{ id: model }],
    apiKey,
  });
  assert.deepEqual(JSON.parse(rows.quit_advice_settings), {
    enabled: true,
    providerId: provider.id,
    model,
  });
  const response = await f.send("POST", "/api/quit/advice", {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).source, "ai");
  assert.equal(outbound.url, "https://advice.local.test/v1/messages");
  assert.equal(outbound.key, apiKey);
  assert.equal(outbound.body.model, model);
});

test("migration keeps an existing binding and provider while preserving an old draft without an endpoint", async (t) => {
  const { db } = await fixture(t);
  const existing = {
    id: "other",
    name: "其他供应商",
    protocol: "openai",
    baseUrl: "https://other.local.test",
    defaultModel: "other-model",
    models: [{ id: "other-model" }],
    apiKey: "other-key",
  };
  const binding = JSON.stringify({
    enabled: true,
    providerId: existing.id,
    model: existing.defaultModel,
  });
  await seed(db, {
    llm_providers: JSON.stringify([existing]),
    quit_advice_settings: binding,
    quit_ai_enabled: "false",
    quit_ai_model: "draft-model",
    quit_ai_api_key: "draft-key",
    quit_ai_unrelated: "keep me",
  });
  await applyMigration(db, sql);

  const rows = await settings(db);
  assert.deepEqual(Object.keys(rows), [
    "llm_providers",
    "quit_advice_settings",
    "quit_ai_unrelated",
  ]);
  assert.equal(rows.quit_advice_settings, binding);
  assert.equal(rows.quit_ai_unrelated, "keep me");
  const providers = JSON.parse(rows.llm_providers);
  assert.equal(providers.length, 2);
  assert.deepEqual(providers[0], existing);
  const draft = providers[1];
  assert.notEqual(draft.id, existing.id);
  assert.deepEqual(draft, {
    id: draft.id,
    name: "戒烟劝告供应商",
    protocol: "openai",
    baseUrl: "",
    defaultModel: "draft-model",
    models: [{ id: "draft-model" }],
    apiKey: "draft-key",
  });

  await applyMigration(db, sql);
  assert.deepEqual(await settings(db), rows);
});

test("missing or empty legacy connection settings never create a blank provider", async (t) => {
  const { db } = await fixture(t);
  await seed(db, { unrelated: "untouched" });
  await applyMigration(db, sql);
  assert.deepEqual(await settings(db), { unrelated: "untouched" });

  await seed(db, {
    quit_ai_enabled: "false",
    quit_ai_protocol: "anthropic",
    quit_ai_base_url: "",
    quit_ai_model: "",
    quit_ai_api_key: "",
  });
  await applyMigration(db, sql);
  const rows = await settings(db);
  assert.deepEqual(Object.keys(rows), ["quit_advice_settings", "unrelated"]);
  assert.deepEqual(JSON.parse(rows.quit_advice_settings), {
    enabled: false,
    model: "",
    providerId: "",
  });
});
