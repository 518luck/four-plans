// @vitest-environment node
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";
import { request } from "../src/api.ts";

function warnings(t) {
  const result = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => result.push(entry));
  t.onTestFinished(() =>
    assert.doesNotMatch(JSON.stringify(result), /private|https?:/),
  );
  return result;
}

test("请求携带生成的 X-Request-Id，日志使用同一编号和脱敏路由模板", async (t) => {
  const logs = warnings(t);
  let sent;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    sent = options;
    return new Response("Bad Gateway", {
      status: 502,
      headers: { "x-request-id": "gateway-request-id" },
    });
  });
  await assert.rejects(
    request(
      "/api/chat/sessions/" +
        "a".repeat(24) +
        "/docs/" +
        "b".repeat(24) +
        "?token=private-token",
    ),
    { status: 502 },
  );
  assert.match(
    sent.headers["X-Request-Id"],
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  );
  assert.equal(logs.length, 1);
  assert.equal(logs[0].httpRequestId, sent.headers["X-Request-Id"]);
  assert.equal(logs[0].route, "/api/chat/sessions/:id/docs/:id");
  assert.equal(logs[0].module, "chat");
  assert.equal(logs[0].upstreamRequestId, "gateway-request-id");
});

test("Open Artifacts 请求失败也带模块、路由和请求编号", async (t) => {
  const logs = warnings(t);
  let sent;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    sent = options;
    throw new TypeError("offline");
  });
  await assert.rejects(request("/api/open-artifacts?token=private-token"), {
    status: 0,
  });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].module, "open-artifacts");
  assert.equal(logs[0].route, "/api/open-artifacts");
  assert.equal(logs[0].httpRequestId, sent.headers["X-Request-Id"]);
  assert.equal(logs[0].reason, "network");
});

test("显式传入的 Headers 保留自己的内容类型和请求头", async (t) => {
  warnings(t);
  let sent;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    sent = options;
    return new Response(null, { status: 204 });
  });
  await request("/api/tasks", {
    method: "POST",
    headers: new Headers({ Accept: "application/json" }),
    body: "{}",
  });
  assert.equal(sent.headers["accept"], "application/json");
  assert.equal(sent.headers["Content-Type"], "application/json");
  assert.ok(sent.headers["X-Request-Id"]);
});
