import assert from "node:assert/strict";
import { test, vi } from "vitest";

test("MCP OAuth 回调拒绝原因经过脱敏，不记录查询参数里的敏感值", async () => {
  const entries = [];
  for (const level of ["warn", "error", "log"])
    vi.spyOn(console, level).mockImplementation((entry) =>
      entries.push({ level, entry }),
    );
  const { completeMcpOAuth } =
    await import("../src/mcpOAuth.ts?oauth-denied-log");
  const state = "a".repeat(64);
  const db = {
    prepare(sql) {
      assert.match(sql, /mcp_oauth_states/);
      const row = {
        state_hash: "ignored",
        user_id: 1,
        server_name: "docs",
        internal_origin: "https://host.test",
        public_origin: "https://local.test",
        return_to: "/settings/mcp",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      };
      return {
        bind() {
          return {
            async first() {
              return row;
            },
          };
        },
      };
    },
  };
  const result = await completeMcpOAuth({
    db,
    env: { OPEN_ARTIFACTS_ORIGIN: "https://host.test" },
    userId: 1,
    query: {
      state,
      error:
        "access_denied https://identity.test/callback?token=private-query-value",
      error_description: "private-description",
    },
    requestOrigin: "https://local.test",
  });
  assert.equal(result.outcome, "failed");
  const record = entries.find(
    ({ entry }) => entry?.event === "mcp.oauth_callback_denied",
  )?.entry;
  assert.ok(record, JSON.stringify(entries));
  assert.equal(record.server, "docs");
  assert.match(record.reason, /access_denied/);
  assert.doesNotMatch(record.reason, /private-query-value/);
  assert.match(record.reason, /\?\[REDACTED\]/);
  assert.doesNotMatch(JSON.stringify(record), /private-description/);
});
