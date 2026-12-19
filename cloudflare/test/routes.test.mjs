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
