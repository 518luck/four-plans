import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";

test("MCP configuration requires login and round-trips Claude-style JSON", async (t) => {
  const path = "/api/settings/mcp";
  const f = await fixture(t);
  const config = {
    mcpServers: {
      remote: {
        displayName: "资料库",
        description: "按关键词检索文档",
        type: "http",
        url: "https://example.com/mcp",
        headers: { Authorization: "Bearer ${EXAMPLE_TOKEN}" },
        allowedTools: ["lookup"],
      },
      events: { type: "sse", url: "https://example.com/sse" },
      local: {
        displayName: "本地服务",
        description: "仅保存配置",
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
    { invalid: { url: "https://example.com/mcp", displayName: "  " } },
    { invalid: { url: "https://example.com/mcp", displayName: 1 } },
    { invalid: { command: "example", description: [] } },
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

test("MCP discovery lists every page without prior approval, executing tools or saving a draft", async (t) => {
  const path = "/api/settings/mcp/discover";
  const requests = [];
  const closed = [];
  const warnings = [];
  const f = await fixture(t, {
    handleStructuredLogs({ level, message }) {
      if (level === "warn") warnings.push(message);
    },
    outboundService: async (request) => {
      const host = new URL(request.url).hostname;
      if (request.method === "DELETE") {
        closed.push(request.headers.get("Mcp-Session-Id"));
        return new Response(null, { status: 204 });
      }
      if (request.method !== "POST") return new Response(null, { status: 405 });
      const { id, method, params } = await request.json();
      requests.push([
        host,
        method,
        params?.cursor,
        request.headers.get("X-Token"),
      ]);
      if (host === "broken.test")
        return new Response("private server error", { status: 503 });
      if (method === "initialize")
        return Response.json(
          {
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "example", version: "1.0.0" },
              capabilities: { tools: {} },
            },
          },
          { headers: { "Mcp-Session-Id": host } },
        );
      if (method === "notifications/initialized")
        return new Response(null, { status: 202 });
      if (method !== "tools/list") return new Response(null, { status: 400 });
      const inputSchema = { type: "object" };
      const result =
        host === "empty.test"
          ? { tools: [] }
          : params?.cursor === "more"
            ? {
                tools: [
                  {
                    name: "rename",
                    inputSchema,
                    annotations: { readOnlyHint: false },
                  },
                  { name: "stats", inputSchema },
                ],
              }
            : {
                tools: [
                  {
                    name: "search_docs",
                    title: "搜索文档",
                    description: "按关键词查找资料。",
                    annotations: { readOnlyHint: true },
                    inputSchema,
                  },
                ],
                nextCursor: "more",
              };
      return Response.json({ jsonrpc: "2.0", id, result });
    },
  });
  const draft = {
    mcpServers: {
      docs: {
        url: "https://docs.test/mcp",
        headers: { "X-Token": "private-header" },
      },
      empty: { type: "streamable-http", url: "https://empty.test/mcp" },
      broken: { url: "https://broken.test/mcp" },
      off: { url: "https://off.test/mcp", enabled: false },
      events: { type: "sse", url: "https://events.test/sse" },
      local: { command: "example" },
    },
  };
  assert.equal((await f.send("POST", path, draft)).status, 401);
  await f.setup();
  assert.equal(
    (
      await f.send("POST", path, {
        mcpServers: {
          ...draft.mcpServers,
          invalid: { url: "file:///bad" },
        },
      })
    ).status,
    400,
  );
  assert.deepEqual(requests, []);
  const response = await f.send("POST", path, draft);
  assert.equal(response.status, 200, await response.clone().text());
  const catalog = await response.json();
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(Object.keys(catalog).sort(), ["broken", "docs", "empty"]);
  assert.deepEqual(catalog.docs.tools, [
    {
      name: "search_docs",
      title: "搜索文档",
      description: "按关键词查找资料。",
      readOnlyHint: true,
    },
    { name: "rename", readOnlyHint: false },
    { name: "stats" },
  ]);
  assert.deepEqual(catalog.empty, { tools: [] });
  assert.ok(catalog.broken.error);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /mcp\.discovery_failed/);
  assert.match(warnings[0], /upstreamStatus\W+503\b/);
  assert.doesNotMatch(warnings[0], /private|broken\.test/);
  assert.doesNotMatch(JSON.stringify(catalog), /private|inputSchema/);
  assert.deepEqual(
    requests.filter(
      ([host, method]) => host === "docs.test" && method === "tools/list",
    ),
    [
      ["docs.test", "tools/list", undefined, "private-header"],
      ["docs.test", "tools/list", "more", "private-header"],
    ],
  );
  assert.ok(
    requests.every(
      ([host, method]) =>
        ["docs.test", "broken.test", "empty.test"].includes(host) &&
        ["initialize", "notifications/initialized", "tools/list"].includes(
          method,
        ),
    ),
  );
  assert.deepEqual(closed.sort(), ["docs.test", "empty.test"]);
  assert.deepEqual(await (await f.send("GET", "/api/settings/mcp")).json(), {
    mcpServers: {},
  });
});
