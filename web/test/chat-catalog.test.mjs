import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesCatalog, searchMcpServers } from "../src/chatCatalog.ts";
import { parseMcpConfig } from "../../shared/mcpConfig.mts";

test("catalog search matches any visible field and ignores case and surrounding spaces", () => {
  const tool = ["查看近期计划", "read_plans", "读取今天和三天计划中的任务"];
  for (const search of ["近期", "  READ_Pla ", "任务", "  ", ""]) {
    assert.ok(matchesCatalog(search, ...tool));
  }
  assert.equal(matchesCatalog("戒烟", ...tool), false);
  assert.equal(matchesCatalog(".*", ...tool), false);
});

test("MCP search includes effective authorizations and leaves the full draft intact", () => {
  const draft = {
    mcpServers: {
      weather: { url: "https://pianam.cn/weather-mcp/mcp" },
      notes: {
        type: "streamable-http",
        url: "https://office.example.com/mcp",
        allowedTools: ["get_note", "list_books"],
        enabled: false,
        headers: { Authorization: "private-header" },
      },
      local: { command: "example", env: { KEY: "private-env" } },
      events: { type: "sse", url: "https://example.com/events" },
    },
  };
  const config = parseMcpConfig(JSON.stringify(draft));
  const names = (search) =>
    searchMcpServers(config, search).map(({ name }) => name);
  assert.deepEqual(names(" QUERY_WEATHER "), ["weather"]);
  assert.deepEqual(names("notes"), ["notes"]);
  assert.deepEqual(names("office"), ["notes"]);
  assert.deepEqual(names("BOOKS"), ["notes"]);
  assert.deepEqual(names("stdio"), ["local"]);
  assert.deepEqual(names("SSE"), ["events"]);
  assert.deepEqual(names("private"), []);
  assert.deepEqual(names(""), Object.keys(draft.mcpServers));
  assert.deepEqual(config, draft);
});
