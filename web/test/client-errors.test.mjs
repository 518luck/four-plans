import assert from "node:assert/strict";
import { test } from "node:test";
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
  t.mock.method(logger, "warn", (entry) => result.push(entry));
  t.after(() => assert.doesNotMatch(JSON.stringify(result), /private|https?:/));
  return result;
}

test("同一个接口区分断网、非 JSON 和响应读取失败，保留原异常", async (t) => {
  const logs = warnings(t);
  const offline = new TypeError("private-network");
  const dropped = new Error("private-read");
  const replies = [
    () => {
      throw offline;
    },
    () => new Response("private-body", { status: 502 }),
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(dropped);
          },
        }),
      ),
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift()());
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
  t.mock.method(AbortSignal, "timeout", () => timeout.signal);
  t.mock.method(globalThis, "fetch", async (_, { signal }) => {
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
  timeout.abort(new DOMException("private-timeout", "TimeoutError"));
  await assert.rejects(request("/api/tasks"), { status: 0 });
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
  t.mock.method(globalThis, "fetch", async () => new Response(bodies.shift()));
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
});

test("部分失败保留原有提示和每一项失败原因", async (t) => {
  t.mock.method(globalThis, "fetch", async (path) =>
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
      getItem() {
        throw new DOMException("private-read", "SecurityError");
      },
      setItem() {
        throw new DOMException("private-write", "QuotaExceededError");
      },
    },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete globalThis.localStorage;
  });
  assert.equal(readPreference("private-account"), null);
  savePreference("private-key", "private-data");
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
  const cause = new TypeError("private-body");
  t.mock.method(globalThis, "fetch", async () => {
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
  assert.equal(logs[0].errorType, "TypeError");
});
