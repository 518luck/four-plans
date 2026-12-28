// @vitest-environment node
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";
import {
  ApiError,
  request,
  sendAiChatMessage,
  purgeSelectedTrash,
} from "../src/api.ts";
import { readPreference, savePreference } from "../src/localPreferences.ts";

function warnings(t) {
  const result = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => result.push(entry));
  t.onTestFinished(() =>
    assert.doesNotMatch(JSON.stringify(result), /private|https?:/),
  );
  return result;
}

test("同一个接口区分断网、非 JSON 和响应读取失败，保留原异常", async (t) => {
  const logs = warnings(t);
  const offline = new TypeError("Connection reset");
  const dropped = new Error("Read interrupted");
  const replies = [
    () => {
      throw offline;
    },
    () =>
      new Response("Bad Gateway token=private-body", {
        status: 502,
        headers: { "x-request-id": "req-gw" },
      }),
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(dropped);
          },
        }),
      ),
  ];
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    replies.shift()(),
  );
  for (const [status, cause] of [
    [0, offline],
    [502, SyntaxError],
    [200, dropped],
  ]) {
    await assert.rejects(
      request("/api/chat/sessions/private-id?token=private-token"),
      (error) =>
        error instanceof ApiError &&
        error.status === status &&
        (cause === SyntaxError
          ? error.cause instanceof SyntaxError
          : error.cause === cause),
    );
  }
  assert.equal(logs[0].message, "Connection reset");
  assert.match(logs[0].stack, /client-errors.test.mjs/);
  assert.equal(logs[1].upstreamBody, "Bad Gateway token=[REDACTED]");
  assert.equal(logs[1].upstreamRequestId, "req-gw");
  assert.equal(logs[1].errorType, "SyntaxError");
  assert.equal(logs[2].message, "Read interrupted");
  assert.ok(
    logs.every(
      (entry) =>
        entry.event === "client.request_failed" && entry.module === "chat",
    ),
  );
  assert.deepEqual(
    logs.map(({ reason, status }) => [reason, status]),
    [
      ["network", 0],
      ["invalid_json", 502],
      ["read_failed", 200],
    ],
  );
});

test("调用者主动取消、接口业务错误不重复告警，超时可识别", async (t) => {
  const logs = warnings(t);
  const timeout = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout.signal);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, { signal }) => {
    signal.throwIfAborted();
    return Response.json(
      { error: "private-error", code: "private-code" },
      { status: 400 },
    );
  });
  await assert.rejects(request("/api/tasks"), { status: 400 });
  await assert.rejects(request("/api/tasks", { signal: AbortSignal.abort() }), {
    status: 0,
  });
  timeout.abort(new DOMException("Request timed out", "TimeoutError"));
  await assert.rejects(request("/api/tasks"), { status: 0 });
  assert.equal(logs[0].message, "Request timed out");
  assert.deepEqual(
    logs.map((e) => e.reason),
    ["timeout"],
  );
});

test("流式聊天分别记录截断、坏帧和缺少响应体，服务端错误帧不重复记录", async (t) => {
  const logs = warnings(t);
  const bodies = [
    '{"type":"delta","text":"private"}\n',
    "private-bad-line",
    null,
    '{"type":"error","status":502,"error":"private-failure"}\n',
  ];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(bodies.shift()),
  );
  while (bodies.length) {
    await assert.rejects(
      sendAiChatMessage(
        { content: "private-question" },
        new AbortController().signal,
        () => {},
      ),
      (error) =>
        error.status === 502 &&
        (bodies.length !== 2 || error.cause instanceof SyntaxError),
    );
  }
  assert.deepEqual(
    logs.map((e) => e.reason),
    ["stream_interrupted", "invalid_frame", "missing_body"],
  );
  assert.equal(logs[1].cause.errorType, "SyntaxError");
  assert.match(logs[1].cause.message, /Unexpected token/);
});

test("部分失败保留原有提示和每一项失败原因", async (t) => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path) =>
    path.endsWith("ok")
      ? new Response(null, { status: 204 })
      : Response.json(
          { error: "conflict" },
          { status: path.endsWith("old") ? 409 : 404 },
        ),
  );
  const items = ["ok", "old", "missing"].map((id) => ({
    source: "task",
    plan: { id, version: 1 },
  }));
  await assert.rejects(
    purgeSelectedTrash(items),
    (error) =>
      /部分计划/.test(error.message) &&
      error instanceof AggregateError &&
      error.errors[0].status === 409 &&
      error.errors[1].status === 404,
  );
});

test("本机偏好降级使用默认值，记录读写错误类型且不暴露键值", (t) => {
  const logs = warnings(t);
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem(key) {
        throw new DOMException("Access denied for " + key, "SecurityError");
      },
      setItem(key, value) {
        throw new DOMException(
          "Cannot store " + value + " at " + key,
          "QuotaExceededError",
        );
      },
    },
  });
  t.onTestFinished(() => {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete globalThis.localStorage;
  });
  assert.equal(readPreference("private-account"), null);
  savePreference("private-key", "private-data");
  assert.equal(logs[0].message, "Access denied for [REDACTED]");
  assert.equal(logs[1].message, "Cannot store [REDACTED] at [REDACTED]");
  assert.deepEqual(
    logs.map((e) => e.errorType),
    ["SecurityError", "QuotaExceededError"],
  );
});

test("聊天提交只在重试耗尽时记录一次，恢复成功不告警", async (t) => {
  const { startRun } = await import("../src/chatRuns.ts");
  const logs = warnings(t);
  const data = { requestId: "b".repeat(32), content: "private-question" };
  const job = {
    id: data.requestId,
    session: { id: "c".repeat(24) },
    state: "running",
  };
  let attempts = 0;
  const cause = new TypeError("Server closed connection for " + data.content);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    if (++attempts === 2) return Response.json(job);
    throw cause;
  });
  const { signal } = new AbortController();
  assert.deepEqual(await startRun(data, signal), job);
  assert.equal(logs.length, 0);
  await assert.rejects(
    startRun(data, signal),
    (error) => error.cause === cause,
  );
  assert.equal(logs.length, 1);
  assert.equal(logs[0].reason, "network");
  assert.equal(logs[0].attempts, 3);
  assert.equal(logs[0].causeType, "TypeError");
  assert.equal(
    logs[0].cause.message,
    "Server closed connection for [REDACTED]",
  );
});

test("后台聊天保留最后一次网关失败的原话和请求编号，不泄露被回显的问题", async (t) => {
  const { startRun } = await import("../src/chatRuns.ts");
  const logs = warnings(t);
  const input = { requestId: "c".repeat(32), content: "private-question" };
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response("Gateway rejected private-question", {
        status: 403,
        headers: { "request-id": "gw-forbidden" },
      }),
  );
  await assert.rejects(startRun(input, new AbortController().signal), {
    status: 403,
  });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].upstreamRequestId, "gw-forbidden");
  assert.equal(logs[0].upstreamBody, "Gateway rejected [REDACTED]");
  assert.equal(logs[0].causeType, "SyntaxError");
});

test("技能文件读取失败时保留浏览器报错，隐藏本地文件名", async (t) => {
  const { uploadEntries } = await import("../src/skillFiles.ts");
  const logs = warnings(t);
  const file = new File(["private-content"], "private-name.txt");
  const cause = new DOMException(
    "Unable to read private-name.txt",
    "NotReadableError",
  );
  vi.spyOn(file, "arrayBuffer").mockImplementation(async () => {
    throw cause;
  });
  await assert.rejects(
    uploadEntries(new Map(), [file], ""),
    (error) => error === cause,
  );
  assert.equal(logs.length, 1);
  assert.equal(logs[0].message, "Unable to read [REDACTED]");
  assert.equal(logs[0].errorType, "NotReadableError");
});
