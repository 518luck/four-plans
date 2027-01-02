import assert from "node:assert/strict";
import { test } from "vitest";
import { HttpError } from "../src/domain.ts";
import { httpErrorFields } from "../src/http.ts";
import { upstreamDetails, upstreamError } from "../../shared/upstream.ts";

test("upstreamBody 在脱敏后截断并带长度标记，仍保留上游请求编号", async () => {
  const secret = "boundary-secret-value";
  const body = "A".repeat(4080) + secret + "B".repeat(20_000) + " tail-secret";
  const response = new Response(null, {
    status: 429,
    headers: { "x-request-id": "upstream-429" },
  });
  const details = upstreamDetails(response, body, [secret, "tail-secret"]);
  assert.equal(details.upstreamStatus, 429);
  assert.equal(details.upstreamRequestId, "upstream-429");
  assert.ok(details.upstreamBody.length < 5000);
  assert.match(details.upstreamBody, /truncated/);
  assert.match(details.upstreamBody, /20\d{3}/);
  assert.doesNotMatch(
    details.upstreamBody,
    /boundary-secret|tail-secret|boundary-sec/,
  );
  assert.equal(details.upstreamBody.includes("[REDACTED]"), true);
});

test("upstreamError 读取原始正文时同样截断，短正文保持原样", async () => {
  const long = await upstreamError(
    new Response("private-token " + "x".repeat(20_000), {
      status: 502,
      headers: { "x-request-id": "upstream-502" },
    }),
    ["private-token"],
  );
  assert.equal(long.upstreamStatus, 502);
  assert.equal(long.upstreamRequestId, "upstream-502");
  assert.match(long.upstreamBody, /truncated/);
  assert.doesNotMatch(long.upstreamBody, /private-token/);
  const short = await upstreamError(
    new Response("Gateway timeout at edge", { status: 504 }),
  );
  assert.equal(short.upstreamBody, "Gateway timeout at edge");
  assert.doesNotMatch(short.upstreamBody, /truncated/);
});

test("upstreamDetails 从大 JSON 正文中仍能提取 request_id", () => {
  const body = JSON.stringify({
    request_id: "body-request-id",
    padding: "p".repeat(20_000),
  });
  const details = upstreamDetails(new Response(null, { status: 500 }), body);
  assert.equal(details.upstreamRequestId, "body-request-id");
  assert.match(details.upstreamBody, /truncated/);
});

test("经 HttpError 汇总的截断正文仍保留截断标记", () => {
  const response = new Response(null, { status: 500 });
  const details = upstreamDetails(response, "x".repeat(20_000));
  const fields = httpErrorFields(
    new HttpError(502, "上游失败", "upstream_failed", details),
  );
  assert.equal(fields.upstreamStatus, 500);
  assert.equal(fields.upstreamBodyTruncated, true);
  assert.match(fields.upstreamBody, /truncated/);
});
