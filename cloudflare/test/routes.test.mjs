import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";

function checkHeaders(response) {
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.equal(response.headers.get("Referrer-Policy"), "same-origin");
}

test("only the api path segment goes through the API router", async (t) => {
  const { send } = await fixture(t);
  for (const path of ["/", "/api-client.js", "/apiary/index.html?next=/api"]) {
    const response = await send("GET", path);
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), "frontend");
  }
  assert.equal((await send("GET", "/api")).status, 401);
  assert.equal((await send("GET", "/api/missing")).status, 401);
});

test("API 记录 D1 原始异常、堆栈和原因链，省略查询参数", async (t) => {
  const errors = [];
  // 空库让读取用户的接口抛出真实的 D1 异常。
  const { send } = await fixture(
    t,
    {
      handleStructuredLogs({ level, message }) {
        if (level === "error") errors.push(message);
      },
    },
    0,
  );
  assert.equal((await send("GET", "/api/board")).status, 401);
  const response = await send("GET", "/api/session?token=private-value");
  assert.equal(response.status, 500);
  assert.equal((await response.json()).code, "internal");
  assert.equal(errors.length, 1);
  assert.match(errors[0], /api\.unexpected_error/);
  assert.match(errors[0], /sourceCode\W+SQLITE_ERROR/);
  assert.match(errors[0], /method\W+GET/);
  assert.match(errors[0], /\/api\/session/);
  assert.match(errors[0], /D1_ERROR: no such table: users/);
  assert.match(errors[0], /stack\W+Error: D1_ERROR/);
  assert.match(errors[0], /cause\W+errorType/);
  assert.doesNotMatch(errors[0], /private-value/);
});

test("模型列表失败只记录一次第三方原文和请求编号，屏蔽密钥、请求头和隐私回显", async (t) => {
  const failures = [];
  const replies = [
    Response.json(
      {
        error: {
          code: "invalid_key",
          message: "Key rejected: private-key (private-header)",
        },
        prompt: "private-input",
      },
      { status: 401, headers: { "x-request-id": "upstream-401" } },
    ),
    new Response("Gateway offline: private-header (private-query-secret)"),
    Response.json({
      request_id: "upstream-200",
      error: {
        type: "insufficient_quota",
        code: "quota_exceeded",
        message: "Your account has insufficient balance.",
      },
      secret: "private-text",
    }),
  ];
  const f = await fixture(t, {
    outboundService: () => replies.shift(),
    handleStructuredLogs({ level, message }) {
      if (level === "error") failures.push(message);
    },
  });
  await f.setup();
  const path = "/api/settings/llm-providers/models?token=private-query";
  const invalid = new TextEncoder().encode("private-invalid");
  assert.equal((await f.send("POST", path, invalid)).status, 400);
  assert.equal((await f.send("POST", path, {})).status, 400);
  assert.equal(failures.length, 0);
  for (const [index, reason] of [
    "http_error",
    "invalid_json",
    "invalid_model_list",
  ].entries()) {
    const res = await f.send("POST", path, {
      baseUrl: "https://private-base.test?key=private-query-secret",
      apiKey: "private-key",
      headers: [{ name: "X-Access-Token", value: "private-header" }],
    });
    assert.equal(res.status, 400);
    const result = await res.json();
    assert.equal(result.code, "ai_failed");
    assert.doesNotMatch(
      JSON.stringify(result),
      /private-|Key rejected|Gateway offline|insufficient balance/,
    );
    assert.equal(failures.length, index + 1);
    assert.match(failures[index], /api\.request_failed/);
    assert.match(failures[index], /\/api\/settings\/llm-providers\/models/);
    assert.match(failures[index], new RegExp("reason\\W+" + reason));
    assert.doesNotMatch(failures[index], /private-/);
  }
  assert.match(failures[0], /upstreamStatus\W+401/);
  assert.match(failures[0], /upstreamRequestId\W+upstream-401/);
  assert.match(failures[0], /upstreamBody.*invalid_key/);
  assert.match(failures[0], /Key rejected: \[REDACTED\] \(\[REDACTED\]\)/);
  assert.match(failures[1], /Gateway offline: \[REDACTED\]/);
  assert.match(failures[2], /upstreamRequestId\W+upstream-200/);
  assert.match(failures[2], /insufficient_quota/);
  assert.match(failures[2], /quota_exceeded/);
  assert.match(failures[2], /Your account has insufficient balance\./);
  assert.match(failures[1], /upstreamStatus\W+200/);
  assert.match(failures[1], /causeType\W+SyntaxError/);
});

test("only exact public routes run before the session check", async (t) => {
  const { send } = await fixture(t);
  const health = await send("GET", "/api/health");
  checkHeaders(health);
  assert.deepEqual(await health.json(), { status: "ok" });
  const session = await send("GET", "/api/session");
  assert.deepEqual(await session.json(), { configured: false, user: null });

  for (const [method, path] of [
    ["GET", "/api/health/"],
    ["GET", "/api/%73ession"],
    ["POST", "/api/session"],
    ["GET", "/api/setup"],
    ["GET", "/api/login"],
    ["GET", "/api/health-reading/library"],
    ["GET", "/api/chat/sessions"],
    ["POST", "/api/tasks"],
    ["GET", "/api/missing"],
  ]) {
    const response = await send(method, path);
    assert.equal(response.status, 401, method + " " + path);
    checkHeaders(response);
    assert.deepEqual(await response.json(), {
      error: "请先登录",
      code: "unauthorized",
    });
  }
  assert.equal((await send("HEAD", "/api/health")).status, 401);
});

test("origin checks precede public and private writes", async (t) => {
  const { send } = await fixture(t);
  for (const path of ["/api/login", "/api/chat/send"]) {
    for (const headers of [
      { Origin: "https://another.test" },
      { "Sec-Fetch-Site": "cross-site" },
    ]) {
      const response = await send("POST", path, {}, headers);
      assert.equal(response.status, 403, path);
      assert.equal((await response.json()).code, "origin");
      checkHeaders(response);
    }
  }
});

test("unsupported methods and malformed paths retain the API 404 response", async (t) => {
  const { send, setup } = await fixture(t);
  await setup();
  const id = "a".repeat(24);
  for (const [method, path] of [
    ["GET", "/api/missing"],
    ["GET", "/api/board/"],
    ["GET", "/api/blog/not-a-number"],
    ["PATCH", "/api/tasks/" + id.slice(1)],
    ["DELETE", "/api/tasks/" + id + "/shelve"],
    ["GET", "/api/recurring/" + id.toUpperCase() + "/records"],
    ["POST", "/api/assistant/proposals/" + id + "a"],
    [
      "GET",
      "/api/chat/sessions/" +
        id +
        "/attachments/" +
        id.slice(0, 16) +
        "/pages/0",
    ],
    ["GET", "/api/savings/entries/1"],
  ]) {
    const response = await send(method, path);
    assert.equal(response.status, 404, method + " " + path);
    checkHeaders(response);
    assert.deepEqual(await response.json(), {
      error: "接口不存在",
      code: "not_found",
    });
  }
  const head = await send("HEAD", "/api/quote");
  assert.equal(head.status, 404);
  assert.equal(await head.text(), "");
  checkHeaders(head);
});

test(
  "会话网关校验登录、同源和只读方法，退出时关闭存量连接",
  { timeout: 8000 },
  async (t) => {
    const f = await fixture(t);
    const root = "/api/chat/dsh/api/";
    const upgrade = (headers = {}) =>
      f.send("GET", root + "remote.mux", undefined, {
        Upgrade: "websocket",
        ...headers,
      });
    assert.equal((await upgrade()).status, 401);
    await f.setup();
    assert.equal((await upgrade({ Origin: "https://other.test" })).status, 403);
    for (const method of [
      "session/prompt",
      "session/cancel",
      "session/create",
      "session/uploadFileBinary",
      "file",
      "commands/execute",
    ])
      assert.equal((await f.send("POST", root + method, {})).status, 404);
    const response = await upgrade();
    assert.equal(response.status, 101);
    const socket = response.webSocket;
    socket.accept();
    const next = new Promise((resolve) =>
      socket.addEventListener("message", (e) => resolve(JSON.parse(e.data)), {
        once: true,
      }),
    );
    socket.send(
      JSON.stringify({
        type: "open",
        streamId: "one",
        endpoint: "session/prompt",
        payload: { args: {} },
      }),
    );
    const rejected = await next;
    assert.equal(rejected.type, "error");
    assert.equal(rejected.error.code, "gateway/method-unavailable");
    const end = new Promise((resolve) =>
      socket.addEventListener("close", resolve, { once: true }),
    );
    assert.equal((await f.send("POST", "/api/logout")).status, 204);
    assert.equal((await end).code, 1008);
  },
);

test("修改密码只关闭被撤销的会话连接", { timeout: 8000 }, async (t) => {
  const f = await fixture(t);
  await f.setup();
  async function connect() {
    const response = await f.send(
      "GET",
      "/api/chat/dsh/api/remote.mux",
      undefined,
      { Upgrade: "websocket" },
    );
    assert.equal(response.status, 101);
    response.webSocket.accept();
    return response.webSocket;
  }
  const other = await connect();
  const end = new Promise((resolve) =>
    other.addEventListener("close", resolve, { once: true }),
  );
  assert.equal(
    (
      await f.send("POST", "/api/login", {
        username: "测试空间",
        password: "test-password-42",
      })
    ).status,
    200,
  );
  const kept = await connect();
  try {
    const response = await f.send("PUT", "/api/account/password", {
      currentPassword: "test-password-42",
      newPassword: "new-password-98",
    });
    assert.equal(response.status, 200, await response.text());
    assert.equal((await end).code, 1008);
    const next = new Promise((resolve) =>
      kept.addEventListener("message", (e) => resolve(JSON.parse(e.data)), {
        once: true,
      }),
    );
    kept.send(
      JSON.stringify({
        type: "open",
        streamId: "one",
        endpoint: "$events",
        payload: { args: {} },
      }),
    );
    assert.equal((await next).value.type, "ready");
  } finally {
    kept.close(1000, "done");
  }
});
