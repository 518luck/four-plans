// @vitest-environment happy-dom
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";
import { installClientLogReporter } from "../src/clientLogs.ts";

function quietConsole(t) {
  for (const level of ["warn", "error"])
    vi.spyOn(console, level).mockImplementation(() => {});
  t.onTestFinished(() => vi.restoreAllMocks());
}

test("生产客户端对 warn 按 25% 采样、error 全量，脱敏后发到 /api/client-logs", (t) => {
  quietConsole(t);
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 204 }));
  const random = vi.spyOn(Math, "random").mockReturnValue(0.9);
  const uninstall = installClientLogReporter();
  t.onTestFinished(uninstall);

  logger.warn({
    event: "client.request_failed",
    message: "timeout token=private-warn",
    httpRequestId: "warn-request",
  });
  assert.equal(fetchMock.mock.calls.length, 0);

  logger.error({
    event: "ui.root_failed",
    message: "render failed token=private-error",
    httpRequestId: "error-request",
  });
  assert.equal(fetchMock.mock.calls.length, 1);
  const [url, init] = fetchMock.mock.calls[0];
  assert.equal(url, "/api/client-logs");
  assert.equal(init.method, "POST");
  assert.equal(init.credentials, "same-origin");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.equal(init.keepalive, true);
  const errorBody = JSON.parse(init.body);
  assert.equal(errorBody.event, "ui.root_failed");
  assert.equal(errorBody.level, 50);
  assert.equal(errorBody.httpRequestId, "error-request");
  assert.ok(Number.isFinite(errorBody.time));
  assert.equal(errorBody.message, "render failed token=[REDACTED]");
  assert.doesNotMatch(init.body, /private-error/);

  random.mockReturnValue(0.1);
  logger.warn({
    event: "client.request_failed",
    message: "timeout token=private-warn-sampled",
    httpRequestId: "warn-request-2",
  });
  assert.equal(fetchMock.mock.calls.length, 2);
  const warnBody = JSON.parse(fetchMock.mock.calls[1][1].body);
  assert.equal(warnBody.event, "client.request_failed");
  assert.equal(warnBody.level, 40);
  assert.equal(warnBody.message, "timeout token=[REDACTED]");
  assert.doesNotMatch(fetchMock.mock.calls[1][1].body, /private-warn/);
});

test("客户端按级别限流且上报失败不影响日志调用", async (t) => {
  quietConsole(t);
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new TypeError("offline"));
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  const uninstall = installClientLogReporter();
  t.onTestFinished(uninstall);

  for (let index = 0; index < 31; index++)
    logger.error({ event: "ui.uncaught_error", message: "failure " + index });
  await Promise.resolve();
  assert.equal(fetchMock.mock.calls.length, 30);
});
