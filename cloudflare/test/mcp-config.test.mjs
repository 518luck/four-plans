import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";

test("MCP configuration requires login and round-trips Claude-style JSON", async (t) => {
  const path = "/api/settings/mcp";
  const f = await fixture(t);
  const config = {
    mcpServers: {
      remote: {
        type: "http",
        url: "https://example.com/mcp",
        headers: { Authorization: "Bearer ${EXAMPLE_TOKEN}" },
        allowedTools: ["lookup"],
      },
      events: { type: "sse", url: "https://example.com/sse" },
      local: {
        command: "example-mcp",
        args: ["--stdio"],
        env: { LANG: "zh_CN" },
      },
    },
  };
  assert.equal((await f.send("GET", path)).status, 401);
  assert.equal((await f.send("PUT", path, config)).status, 401);
  await f.setup();
  assert.deepEqual(await (await f.send("GET", path)).json(), {
    mcpServers: {},
  });

  const saved = await f.send("PUT", path, config);
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), config);

  for (const mcpServers of [
    [],
    { invalid: { url: "file:///etc/mcp" } },
    { invalid: { url: "https://example.com/mcp", headers: { Accept: [] } } },
    { invalid: { url: "https://example.com/mcp", allowedTools: "lookup" } },
    { invalid: { url: "https://example.com/mcp", allowedTools: [" "] } },
    { invalid: { type: "stdio", command: "test", args: "start" } },
    {
      invalid: {
        type: "http",
        url: "https://example.com/mcp",
        command: "test",
      },
    },
  ]) {
    assert.equal((await f.send("PUT", path, { mcpServers })).status, 400);
  }
  const reloaded = await f.send("GET", path);
  assert.equal(reloaded.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await reloaded.json(), config);
});
