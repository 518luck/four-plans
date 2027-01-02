import assert from "node:assert/strict";
import { test } from "vitest";
import { chatEvents } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";
import { collectLogs } from "./logging-helper.mjs";

test("API 接受合法 X-Request-Id，缺失或非法时生成并在响应和错误日志中关联 httpRequestId", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, { handleStructuredLogs }, 0);
  const health = await f.send("GET", "/api/health", undefined, {
    "X-Request-Id": "client-req_1",
  });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("X-Request-Id"), "client-req_1");

  const failed = await f.send("GET", "/api/session", undefined, {
    "X-Request-Id": "client-req_2",
  });
  assert.equal(failed.status, 500);
  assert.equal(failed.headers.get("X-Request-Id"), "client-req_2");
  const failure = entries.find(
    (entry) => entry.event === "api.unexpected_error",
  );
  assert.ok(failure, "expected api.unexpected_error");
  assert.equal(failure.httpRequestId, "client-req_2");
  assert.equal(failure.method, "GET");
  assert.equal(failure.route, "/api/session");

  entries.length = 0;
  const invalid = await f.send("GET", "/api/session", undefined, {
    "X-Request-Id": "invalid id!",
  });
  assert.equal(invalid.status, 500);
  const generated = invalid.headers.get("X-Request-Id");
  assert.ok(generated);
  assert.notEqual(generated, "invalid id!");
  assert.match(generated, /^[0-9a-f-]{36}$/);
  const invalidFailure = entries.find(
    (entry) => entry.event === "api.unexpected_error",
  );
  assert.equal(invalidFailure.httpRequestId, generated);
});

test("ChatHost 响应与错误日志携带 X-Request-Id，聊天 run 的 requestId 语义不变", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, {
    handleStructuredLogs,
    outboundService: async () =>
      new Response("provider-secret", {
        status: 400,
        headers: { "x-request-id": "provider-400" },
      }),
  });
  await f.setup();
  const listed = await f.send(
    "GET",
    "/api/chat/sessions?space=chat",
    undefined,
    {
      "X-Request-Id": "chat-http-list",
    },
  );
  assert.equal(listed.status, 200);
  assert.equal(listed.headers.get("X-Request-Id"), "chat-http-list");

  const provider = await f.send("PUT", "/api/settings/llm-providers", {
    id: "fixture",
    name: "测试",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: "fixture-model",
  });
  assert.equal(provider.status, 200, await provider.text());

  const runId = "a".repeat(32);
  const failed = await f.send(
    "POST",
    "/api/chat/send",
    {
      requestId: runId,
      space: "chat",
      providerId: "fixture",
      model: "fixture-model",
      content: "问题",
      includeContext: false,
    },
    { "X-Request-Id": "chat-http-run" },
  );
  assert.equal(failed.status, 400, await failed.clone().text());
  assert.equal(failed.headers.get("X-Request-Id"), "chat-http-run");
  assert.equal(failed.headers.get("X-Four-Plans-Error-Logged"), "1");
  const failure = entries.find(
    (entry) =>
      entry.event === "api.request_failed" &&
      entry.httpRequestId === "chat-http-run",
  );
  assert.ok(failure, "expected api.request_failed");
  assert.equal(failure.method, "POST");
  assert.equal(failure.route, "/api/chat/send");
  assert.equal(failure.upstreamStatus, 400);
  assert.equal(failure.upstreamRequestId, "provider-400");
});

test("流式聊天首帧后失败的直接 apiError 日志带 httpRequestId 和已有请求标识", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, {
    handleStructuredLogs,
    outboundService: async () =>
      new Response(
        'data: {"choices":[{"delta":{"content":"已显示的"}}]}\n\ndata: {"error":{"message":"Network connection lost"}}\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  });
  await f.setup();
  const provider = await f.send("PUT", "/api/settings/llm-providers", {
    id: "fixture",
    name: "测试",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: "fixture-model",
  });
  assert.equal(provider.status, 200, await provider.text());
  const runId = "c".repeat(32);
  const response = await f.send(
    "POST",
    "/api/chat/send",
    {
      requestId: runId,
      space: "chat",
      providerId: "fixture",
      model: "fixture-model",
      content: "继续",
      includeContext: false,
    },
    { Accept: "application/x-ndjson", "X-Request-Id": "chat-stream-1" },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Request-Id"), "chat-stream-1");
  const events = await Array.fromAsync(chatEvents(response));
  assert.equal(events.at(-1).type, "error");
  const failure = entries.find(
    (entry) =>
      (entry.event === "api.request_failed" ||
        entry.event === "api.unexpected_error") &&
      entry.httpRequestId === "chat-stream-1",
  );
  assert.ok(failure, "expected stream failure log");
  assert.equal(failure.requestId, runId);
  assert.equal(failure.method, "POST");
  assert.equal(failure.route, "/api/chat/send");
});
