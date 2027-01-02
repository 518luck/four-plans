import assert from "node:assert/strict";
import { test, vi } from "vitest";

function fakeStore() {
  const rows = new Map();
  const db = {
    prepare(sql) {
      function execute(args, firstOnly) {
        if (/SELECT password_hash FROM users/.test(sql))
          return Promise.resolve(
            firstOnly ? { password_hash: "fixture-password-hash" } : undefined,
          );
        if (
          /SELECT session_cookie, mcp_tokens FROM open_artifacts_users/.test(
            sql,
          )
        ) {
          const row = rows.get(Number(args[0]));
          return Promise.resolve(
            firstOnly ? (row ? { ...row } : null) : undefined,
          );
        }
        if (/INSERT INTO open_artifacts_users/.test(sql)) {
          const userId = Number(args[0]);
          const value = args[1];
          const row = rows.get(userId) ?? {
            session_cookie: null,
            mcp_tokens: null,
          };
          if (/session_cookie/.test(sql)) row.session_cookie = value;
          else if (/mcp_tokens/.test(sql)) row.mcp_tokens = value;
          rows.set(userId, row);
          return Promise.resolve({ meta: { changes: 1 } });
        }
        throw new Error("unexpected SQL: " + sql);
      }
      return {
        bind(...args) {
          return {
            first: () => execute(args, true),
            run: () => execute(args, false),
            all: () => Promise.resolve({ results: [] }),
          };
        },
        first: () => execute([], true),
        run: () => execute([], false),
      };
    },
  };
  return { db, rows };
}

test("Open Artifacts 令牌与会话获取保留上游证据并记录静默分支", async () => {
  const entries = [];
  for (const level of ["warn", "error", "log"])
    vi.spyOn(console, level).mockImplementation((entry) => entries.push(entry));
  const { ensureHostMcpToken } =
    await import("../src/openArtifactsAuth.ts?auth-log-capture");
  const { sealHostCredential } =
    await import("../src/mcpOAuth.ts?auth-log-seal");
  const env = {
    OPEN_ARTIFACTS_ORIGIN: "https://host.test",
    OPEN_ARTIFACTS_PUBLIC_ORIGIN: "https://public.test",
    OPEN_ARTIFACTS_SSO_SECRET: "s".repeat(32),
  };
  const user = { id: 1, username: "测试用户" };
  const calls = [];
  let handler = async () => {
    throw new Error("fetch handler not configured");
  };
  vi.stubGlobal("fetch", async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    return handler(url, init);
  });
  const authOk = () =>
    new Response(
      JSON.stringify({ principal: { kind: "user", name: "Owner" } }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "oa_session=host-session; Path=/; HttpOnly",
        },
      },
    );

  // Missing/invalid Host settings used to return silently.
  entries.length = 0;
  calls.length = 0;
  handler = async () => {
    throw new Error("fetch should not run");
  };
  assert.equal(await ensureHostMcpToken(fakeStore().db, {}, user), null);
  assert.equal(calls.length, 0);
  let record = entries.find(
    (entry) => entry?.event === "open_artifacts.auth_unconfigured",
  );
  assert.ok(record, JSON.stringify(entries));
  assert.equal(record.userId, 1);

  // Host /auth.me non-2xx keeps status, request id, body and parse reason.
  entries.length = 0;
  calls.length = 0;
  handler = async (url) => {
    assert.equal(url.pathname, "/api/open-artifacts.auth.me");
    return new Response("Host session expired", {
      status: 503,
      headers: { "x-request-id": "host-session-503" },
    });
  };
  assert.equal(await ensureHostMcpToken(fakeStore().db, env, user), null);
  assert.equal(calls.length, 1);
  record = entries.find(
    (entry) => entry?.event === "open_artifacts.host_session_missing",
  );
  assert.ok(record, JSON.stringify(entries));
  assert.equal(record.userId, 1);
  assert.equal(record.reason, "http_error");
  assert.equal(record.upstreamStatus, 503);
  assert.equal(record.upstreamRequestId, "host-session-503");
  assert.match(record.upstreamBody, /Host session expired/);
  assert.equal(
    entries.filter((entry) => typeof entry?.event === "string").length,
    1,
  );

  // Authorize response failures and unredacted location previously disappeared.
  for (const scenario of [
    {
      status: 400,
      location:
        "https://public.test/cb?error=private_error&state=private_state",
      reason: "unexpected_status",
      event: "open_artifacts.authorize_failed",
    },
    {
      status: 302,
      reason: "missing_location",
      event: "open_artifacts.authorize_failed",
    },
    {
      status: 302,
      location: "not a url ?token=private",
      reason: "invalid_location",
      event: "open_artifacts.authorize_failed",
    },
    {
      status: 302,
      location:
        "https://public.test/cb?error=private_error&state=private_state",
      reason: "missing_code",
      event: "open_artifacts.authorize_no_code",
    },
  ]) {
    entries.length = 0;
    calls.length = 0;
    handler = async (url) => {
      if (url.pathname === "/api/open-artifacts.auth.me") return authOk();
      assert.equal(url.pathname, "/oauth/authorize");
      return new Response(null, {
        status: scenario.status,
        headers: scenario.location ? { location: scenario.location } : {},
      });
    };
    assert.equal(await ensureHostMcpToken(fakeStore().db, env, user), null);
    record = entries.find((entry) => entry?.event === scenario.event);
    assert.ok(record, JSON.stringify(entries));
    assert.equal(record.userId, 1);
    if (scenario.event === "open_artifacts.authorize_failed") {
      assert.equal(record.status, scenario.status);
      assert.equal(record.reason, scenario.reason);
    }
    if (scenario.reason === "invalid_location") {
      assert.doesNotMatch(JSON.stringify(record), /not a url|token=private/);
    } else if (scenario.location) {
      assert.equal(record.location, "https://public.test/cb?[REDACTED]");
      assert.doesNotMatch(
        JSON.stringify(record),
        /private_error|private_state/,
      );
    } else {
      assert.equal("location" in record, false);
    }
    if (scenario.reason === "invalid_location") {
      assert.equal(record.errorType, "TypeError");
    }
  }

  // Token endpoint failures keep upstream status/body/request id and reason.
  for (const scenario of [
    {
      response: () =>
        new Response("token rejected private-code private-token-body", {
          status: 500,
          headers: { "x-request-id": "token-500" },
        }),
      reason: "http_error",
      status: 500,
      requestId: "token-500",
    },
    {
      response: () =>
        new Response("not json", {
          status: 200,
          headers: { "x-request-id": "token-200" },
        }),
      reason: "invalid_json",
      status: 200,
      requestId: "token-200",
    },
    {
      response: () =>
        Response.json(
          { refresh_token: "private-refresh-token" },
          { headers: { "x-request-id": "token-missing" } },
        ),
      reason: "missing_token",
      status: 200,
      requestId: "token-missing",
    },
  ]) {
    entries.length = 0;
    calls.length = 0;
    handler = async (url) => {
      if (url.pathname === "/api/open-artifacts.auth.me") return authOk();
      if (url.pathname === "/oauth/authorize")
        return new Response(null, {
          status: 302,
          headers: {
            location:
              "https://public.test/cb?code=private-code&state=private-state",
          },
        });
      assert.equal(url.pathname, "/oauth/token");
      return scenario.response();
    };
    assert.equal(await ensureHostMcpToken(fakeStore().db, env, user), null);
    record = entries.find(
      (entry) => entry?.event === "open_artifacts.token_exchange_failed",
    );
    assert.ok(record, JSON.stringify(entries));
    assert.equal(record.userId, 1);
    assert.equal(record.reason, scenario.reason);
    assert.equal(record.upstreamStatus, scenario.status);
    assert.equal(record.upstreamRequestId, scenario.requestId);
    assert.doesNotMatch(
      JSON.stringify(record),
      /private-code|private-refresh-token/,
    );
    if (scenario.reason === "invalid_json")
      assert.equal(record.causeType, "SyntaxError");
    assert.equal(
      entries.filter(
        (entry) => entry?.event === "open_artifacts.token_authorize_failed",
      ).length,
      0,
    );
  }

  // Refresh failures keep upstream evidence and redact the refresh token.
  entries.length = 0;
  calls.length = 0;
  const refreshed = fakeStore();
  refreshed.rows.set(1, {
    session_cookie: null,
    mcp_tokens: await sealHostCredential(
      refreshed.db,
      1,
      "open-artifacts-host-mcp",
      JSON.stringify({
        accessToken: "stale-access",
        refreshToken: "private-refresh-token",
        expiresAt: 0,
      }),
    ),
  });
  handler = async (url) => {
    if (url.pathname === "/oauth/token")
      return new Response("refresh rejected private-refresh-token", {
        status: 503,
        headers: { "x-request-id": "refresh-503" },
      });
    throw new Error("Host unreachable");
  };
  assert.equal(await ensureHostMcpToken(refreshed.db, env, user), null);
  assert.equal(calls[0].url.pathname, "/oauth/token");
  record = entries.find(
    (entry) => entry?.event === "open_artifacts.token_refresh_failed",
  );
  assert.ok(record, JSON.stringify(entries));
  assert.equal(record.userId, 1);
  assert.equal(record.upstreamStatus, 503);
  assert.equal(record.upstreamRequestId, "refresh-503");
  assert.match(record.upstreamBody, /refresh rejected/);
  assert.doesNotMatch(record.upstreamBody, /private-refresh-token/);
  assert.equal(
    entries.filter(
      (entry) => entry?.event === "open_artifacts.token_refresh_failed",
    ).length,
    1,
  );
  vi.unstubAllGlobals();
});
