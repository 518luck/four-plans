import assert from "node:assert/strict";
import { test } from "vitest";
import { CLIENT_LOG_MAX_BYTES } from "../../shared/clientLogs.ts";
import { CLIENT_LOG_RATE_LIMIT } from "../src/routes/clientLogs.ts";
import { fixture } from "./fixture.mjs";
import { collectLogs } from "./logging-helper.mjs";

function report(overrides = {}) {
  return {
    event: "ui.root_failed",
    time: 1798900000000,
    level: 50,
    message: "render failed token=private-token",
    errorType: "Error",
    httpRequestId: "original-request-1",
    ...overrides,
  };
}

function browserEntries(entries) {
  return entries.filter((entry) => entry.event.startsWith("browser."));
}

test("客户端日志上报需要登录", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, { handleStructuredLogs });
  const response = await f.send("POST", "/api/client-logs", report());
  assert.equal(response.status, 401);
  assert.equal(browserEntries(entries).length, 0);
});

test("已登录上报经服务端重新脱敏后以 browser.<原 event> 写入 Pino", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, { handleStructuredLogs });
  await f.setup();
  const response = await f.send(
    "POST",
    "/api/client-logs",
    report({
      nested: { token: "private-secret", api_key: "private-key" },
      componentStack: "at page (https://private.test/app?token=private-query)",
    }),
    { "X-Request-Id": "report-request-1" },
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("X-Request-Id"), "report-request-1");
  const [entry] = browserEntries(entries);
  assert.ok(entry, JSON.stringify(entries));
  assert.equal(entry.event, "browser.ui.root_failed");
  assert.equal(entry.clientTime, 1798900000000);
  assert.equal(entry.reportRequestId, "report-request-1");
  assert.equal(entry.httpRequestId, "original-request-1");
  assert.equal(entry.message, "render failed token=[REDACTED]");
  assert.equal(entry.nested.token, "[REDACTED]");
  assert.equal(entry.nested.api_key, "[REDACTED]");
  assert.doesNotMatch(
    JSON.stringify(entry),
    /private-token|private-secret|private-key|private-query/,
  );
});

test("错误格式、非 JSON 和超限的上报被拒绝且不写日志", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, { handleStructuredLogs });
  await f.setup();
  const invalidContentType = await f.send(
    "POST",
    "/api/client-logs",
    report(),
    { "Content-Type": "text/plain" },
  );
  assert.equal(invalidContentType.status, 415);
  for (const body of [
    report({ event: "missing_dot" }),
    report({ level: 30 }),
    report({ time: "now" }),
  ]) {
    const response = await f.send("POST", "/api/client-logs", body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  const malformed = await f.send(
    "POST",
    "/api/client-logs",
    new TextEncoder().encode("{bad json"),
  );
  assert.equal(malformed.status, 400);
  const oversized = await f.send(
    "POST",
    "/api/client-logs",
    new TextEncoder().encode(
      JSON.stringify(report({ padding: "x".repeat(CLIENT_LOG_MAX_BYTES) })),
    ),
  );
  assert.equal(oversized.status, 413);
  assert.equal(browserEntries(entries).length, 0);
});

test("同一用户超过每分钟上报上限后返回 429，不再写入日志", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, { handleStructuredLogs });
  await f.setup();
  for (let index = 0; index < CLIENT_LOG_RATE_LIMIT; index++) {
    const response = await f.send(
      "POST",
      "/api/client-logs",
      report({ level: 40, message: "warn " + index }),
    );
    assert.equal(response.status, 204, String(index));
  }
  const limited = await f.send("POST", "/api/client-logs", report());
  assert.equal(limited.status, 429);
  assert.equal(browserEntries(entries).length, CLIENT_LOG_RATE_LIMIT);
});
