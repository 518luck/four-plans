import assert from "node:assert/strict";
import { test } from "node:test";
import gateway from "../src/skillGateway.ts";

test("the gateway only posts to the fixed VPC hook and does not forward user headers", async () => {
  const calls = [];
  const env = {
    JOB_KEY: "test-secret",
    RUNNER: {
      async fetch(url, init) {
        calls.push(new Request(url, { ...init, duplex: "half" }));
        return Response.json({ log: [], files: [] });
      },
    },
  };
  for (const request of [
    new Request("https://skills.internal/run"),
    new Request("https://skills.internal/other", { method: "POST" }),
  ]) {
    assert.equal((await gateway.fetch(request, env)).status, 404);
  }
  const body = JSON.stringify({
    job: { commands: [["python3", "-V"]], outputs: [] },
  });
  const request = new Request("https://skills.internal/run?url=other", {
    method: "POST",
    headers: { Authorization: "Bearer incoming", Cookie: "private" },
    body,
  });
  const response = await gateway.fetch(request, env);
  assert.deepEqual(await response.json(), { log: [], files: [] });
  assert.equal(calls.length, 1);
  const [outgoing] = calls;
  assert.equal(outgoing.url, "http://runner.internal/hooks/run");
  assert.equal(outgoing.method, "POST");
  assert.equal(outgoing.redirect, "manual");
  assert.equal(outgoing.headers.get("Cookie"), null);
  assert.equal(outgoing.headers.get("Authorization"), "Bearer test-secret");
  assert.equal(outgoing.headers.get("Content-Type"), "application/json");
  assert.equal(await outgoing.text(), body);
});

test("production uses the private service, local Docker stays local and the base config is read-only", async () => {
  const { unstable_readConfig } = await import("wrangler");
  const config = (file, env = "") =>
    unstable_readConfig({ config: `${import.meta.dirname}/../${file}`, env });
  const base = config("wrangler.jsonc");
  const local = config("wrangler.jsonc", "sandbox");
  const online = config("wrangler.jsonc", "production");
  const gateway = config("wrangler.skills.jsonc");
  assert.deepEqual(online.services, [
    { binding: "SKILL_SANDBOX", service: gateway.name },
  ]);
  assert.equal(online.containers?.length ?? 0, 0);
  assert.equal(gateway.workers_dev, false);
  assert.equal(gateway.preview_urls, false);
  assert.deepEqual(gateway.secrets.required, ["JOB_KEY"]);
  assert.equal(gateway.vpc_services[0].binding, "RUNNER");
  assert.equal(base.services.length, 0);
  assert.equal(local.services.length, 0);
  assert.equal(local.durable_objects.bindings[0].name, "SKILL_SANDBOX");
  assert.equal(online.name, base.name);
  for (const key of ["d1_databases", "vars", "browser", "triggers", "assets"])
    assert.deepEqual(online[key], base[key]);
});
