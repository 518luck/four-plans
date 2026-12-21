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

test("local development uses only the remote skill service and keeps D1 local", async () => {
  const { unstable_readConfig } = await import("wrangler");
  const config = (file, env = "") =>
    unstable_readConfig({ config: `${import.meta.dirname}/../${file}`, env });
  const local = config("wrangler.jsonc");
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
  assert.deepEqual(local.services, [
    { binding: "SKILL_SANDBOX", service: gateway.name, remote: true },
  ]);
  assert.equal(local.containers?.length ?? 0, 0);
  assert.ok(!local.d1_databases[0].remote);
  assert.ok(!local.browser.remote);
  assert.equal(online.name, local.name);
  assert.equal(local.vars.LOCAL_CHAT_KEEPALIVE, true);
  assert.deepEqual(online.vars, { ...local.vars, LOCAL_CHAT_KEEPALIVE: false });
  for (const key of ["d1_databases", "browser", "triggers", "assets"])
    assert.deepEqual(online[key], local[key]);
});
