import assert from "node:assert/strict";
import { test } from "vitest";
import { fixture, origin } from "./fixture.mjs";
import { collectLogs, waitFor } from "./logging-helper.mjs";

test("cron 文件维护在 waitUntil 中失败时记录 cron、阶段和异常字段", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    durableObjects: {},
    handleStructuredLogs,
  });
  entries.length = 0;
  const scheduledTime = Date.parse("2026-10-13T01:05:00Z");
  const response = await f.mf.dispatchFetch(
    `${origin}/cdn-cgi/local/scheduled?time=${scheduledTime}&cron=${encodeURIComponent("* * * * *")}`,
  );
  assert.equal(response.status, 200, await response.text());
  await waitFor(() =>
    entries.some(
      (entry) => entry.event === "scheduled.files_maintenance_failed",
    ),
  );
  const [failure] = entries.filter(
    (entry) => entry.event === "scheduled.files_maintenance_failed",
  );
  assert.equal(failure.cron, "* * * * *");
  assert.equal(failure.stage, "host_migrate");
  assert.equal(failure.errorType, "TypeError");
  assert.equal(
    entries.filter((entry) => entry.event === "scheduled.run_failed").length,
    0,
  );
});

test("登出与改密后的会话撤销失败记录操作和异常字段，不记录 token", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, { durableObjects: {}, handleStructuredLogs });
  await f.setup();
  const cookie = f.cookie;
  const token = cookie.split("=")[1];
  assert.match(token, /^[0-9a-f]{64}$/);
  entries.length = 0;
  const changed = await f.send("PUT", "/api/account/password", {
    currentPassword: "test-password-42",
    newPassword: "new-password-98",
  });
  assert.equal(changed.status, 200, await changed.clone().text());
  await waitFor(() =>
    entries.some((entry) => entry.event === "account.chat_revoke_failed"),
  );
  const passwordLog = entries.find(
    (entry) => entry.event === "account.chat_revoke_failed",
  );
  assert.equal(passwordLog.operation, "password");
  assert.equal(passwordLog.keepCurrent, true);
  assert.ok(passwordLog.message);
  assert.equal(JSON.stringify(passwordLog).includes(token), false);

  entries.length = 0;
  const logout = await f.send("POST", "/api/logout");
  assert.equal(logout.status, 204);
  await waitFor(() =>
    entries.some((entry) => entry.event === "account.chat_revoke_failed"),
  );
  const logoutLog = entries.find(
    (entry) => entry.event === "account.chat_revoke_failed",
  );
  assert.equal(logoutLog.operation, "logout");
  assert.equal(logoutLog.keepCurrent, false);
  assert.equal(JSON.stringify(logoutLog).includes(token), false);
});

test("Open Artifacts 状态读取失败、坏 JSON 与非 2xx 均记录且保持原响应", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const host = "http://host.test:4900";
  let mode = "bad-json";
  const f = await fixture(t, {
    bindings: { OPEN_ARTIFACTS_ORIGIN: host },
    handleStructuredLogs,
    outboundService: () => {
      if (mode === "bad-json")
        return new Response("<!doctype html>not json", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      return new Response("Host unavailable", {
        status: 503,
        headers: { "x-request-id": "host-503" },
      });
    },
  });
  await f.setup();
  entries.length = 0;
  let response = await f.send("GET", "/api/open-artifacts");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    configured: true,
    available: true,
    signedIn: false,
    user: null,
  });
  const invalid = entries.find(
    (entry) => entry.event === "open_artifacts.status_invalid_json",
  );
  assert.ok(invalid, JSON.stringify(entries));
  assert.equal(invalid.userId, 1);
  assert.equal(invalid.upstreamStatus, 200);
  assert.equal(invalid.errorType, "SyntaxError");

  mode = "503";
  entries.length = 0;
  response = await f.send("GET", "/api/open-artifacts");
  assert.deepEqual(await response.json(), {
    configured: true,
    available: false,
    signedIn: false,
    user: null,
  });
  const unavailable = entries.find(
    (entry) => entry.event === "open_artifacts.status_failed",
  );
  assert.ok(unavailable, JSON.stringify(entries));
  assert.equal(unavailable.reason, "http_error");
  assert.equal(unavailable.upstreamStatus, 503);
  assert.equal(unavailable.upstreamRequestId, "host-503");
});

test("Open Artifacts 状态读取抛出的会话存储异常由空 catch 记录", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const host = "http://host.test:4900";
  const f = await fixture(t, {
    bindings: {
      OPEN_ARTIFACTS_ORIGIN: host,
      OPEN_ARTIFACTS_PUBLIC_ORIGIN: origin,
      OPEN_ARTIFACTS_SSO_SECRET: "s".repeat(32),
    },
    handleStructuredLogs,
    outboundService: async () =>
      Response.json(
        { principal: { kind: "user", name: "Owner" } },
        {
          headers: {
            "set-cookie": "oa_session=host-session; Path=/; HttpOnly",
          },
        },
      ),
  });
  await f.setup();
  // The Host credential vault needs the login password hash; removing it
  // makes storing the returned Host session fail inside readMe().
  await f.db.prepare("UPDATE users SET password_hash='' WHERE id=1").run();
  entries.length = 0;
  const response = await f.send("GET", "/api/open-artifacts");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    configured: true,
    available: false,
    signedIn: false,
    user: null,
  });
  const failure = entries.find(
    (entry) => entry.event === "open_artifacts.status_failed",
  );
  assert.ok(failure, JSON.stringify(entries));
  assert.equal(failure.configured, true);
  assert.equal(failure.userId, 1);
  assert.equal(failure.reason, "request_failed");
  assert.ok(failure.message);
  assert.doesNotMatch(JSON.stringify(failure), /host-session/);
});

test("Open Artifacts 代理的认证与会话加载失败被捕获并记录，不绕过代理日志", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const token = "b".repeat(64);
  const f = await fixture(
    t,
    {
      bindings: { OPEN_ARTIFACTS_ORIGIN: "http://host.test:4900" },
      handleStructuredLogs,
      outboundService: () => {
        throw new Error("Host must not be called");
      },
    },
    0,
  );
  entries.length = 0;
  const response = await f.send(
    "GET",
    "/a/art_000000000000000000000001?token=private-query",
    undefined,
    { Cookie: `four_plans_session=${token}` },
  );
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.code, "open_artifacts_unavailable");
  const failure = entries.find(
    (entry) => entry.event === "open_artifacts.proxy_failed",
  );
  assert.ok(failure, JSON.stringify(entries));
  assert.equal(failure.path, "/a/art_000000000000000000000001");
  assert.equal(failure.method, "GET");
  assert.match(failure.message, /no such table: sessions/);
  assert.equal(JSON.stringify(failure).includes(token), false);
  assert.equal(JSON.stringify(failure).includes("private-query"), false);
});
