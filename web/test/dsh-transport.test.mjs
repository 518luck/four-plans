import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";
import { browserTransport } from "../src/chatPlugins/sessionClient.ts";

function warnings(t) {
  const result = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => result.push(entry));
  t.onTestFinished(() =>
    assert.doesNotMatch(JSON.stringify(result), /private|https?:/),
  );
  return result;
}

test("DSH 传输网络失败带请求编号和脱敏路由", async (t) => {
  const logs = warnings(t);
  let sent;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    sent = { url, init };
    throw new TypeError(
      "offline for /api/chat/dsh/api/sessions/private-session?token=private-token",
    );
  });
  const transport = browserTransport();
  await assert.rejects(
    transport.fetch("api/sessions/private-session?token=private-token", {
      method: "POST",
      body: JSON.stringify({ secret: "private-body" }),
    }),
    TypeError,
  );
  assert.equal(
    sent.url,
    "/api/chat/dsh/api/sessions/private-session?token=private-token",
  );
  assert.match(
    sent.init.headers["X-Request-Id"],
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  );
  assert.equal(logs.length, 1);
  assert.equal(logs[0].event, "chat.dsh_transport_failed");
  assert.equal(logs[0].httpRequestId, sent.init.headers["X-Request-Id"]);
  assert.equal(logs[0].route, "/api/chat/dsh/api/sessions/:id");
  assert.equal(logs[0].path, "/api/chat/dsh/api/sessions/:id");
  assert.equal(logs[0].reason, "network");
});

test("DSH 非成功响应和响应流读取失败各记录一次", async (t) => {
  const logs = warnings(t);
  let sentHeaders;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    sentHeaders = init.headers;
    if (logs.length === 0) return new Response("bad gateway", { status: 503 });
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new Error("stream broke"));
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  const transport = browserTransport();
  const unavailable = await transport.fetch("api/sessions", { method: "POST" });
  assert.equal(unavailable.status, 503);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].event, "chat.dsh_transport_failed");
  assert.equal(logs[0].reason, "http_error");
  assert.equal(logs[0].status, 503);
  assert.equal(logs[0].httpRequestId, sentHeaders["X-Request-Id"]);

  const broken = await transport.fetch("api/sessions", { method: "POST" });
  await assert.rejects(broken.json());
  assert.equal(logs.length, 2);
  assert.equal(logs[1].event, "chat.dsh_transport_failed");
  assert.equal(logs[1].reason, "read_failed");
  assert.equal(logs[1].message, "stream broke");
  assert.equal(logs[1].errorType, "Error");
});
