import assert from "node:assert/strict";
import test from "node:test";
import { chatEvents, completion } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

const path = "/api/settings/llm-providers";
const provider = {
  id: "gateway",
  name: "中转",
  baseUrl: "https://relay.test/v1",
  protocol: "openai",
  defaultModel: "demo",
};
const ua = { name: "User-Agent", value: "My Client/1.2" };
const token = { name: "X-Access-Token", value: "private-header" };
const connection = { providerId: provider.id };

async function setup(t) {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls.push(request);
      if (request.url.includes("/redirect/"))
        return Response.redirect("https://other.test/redirected", 307);
      if (request.method === "GET")
        return Response.json({ data: [{ id: "demo" }] });
      return completion("ok", await request.json());
    },
  });
  await f.setup();
  async function send(action, body, status = 200) {
    const res = await f.send(
      action ? "POST" : body ? "PUT" : "GET",
      action ? path + "/" + action : path,
      body,
    );
    const data = await res.text();
    assert.equal(res.status, status, data);
    assert.doesNotMatch(data, /private-header/);
    return JSON.parse(data);
  }
  return { f, calls, send };
}

test("流式聊天和自动标题使用同一供应商的请求头，实时和保存的轨迹均不含凭据", async (t) => {
  const { f, calls, send } = await setup(t);
  await send("", { ...provider, apiKey: "fixture-key", headers: [ua, token] });
  const response = await f.send(
    "POST",
    "/api/chat/send",
    {
      ...connection,
      model: "demo",
      content: "帮我安排周末的读书活动",
      includeContext: false,
    },
    { Accept: "application/x-ndjson; trajectory=1" },
  );
  const events = await Array.fromAsync(chatEvents(response));
  assert.equal(events.at(-1).type, "done");
  assert.equal(calls.length, 2);
  for (const { headers } of calls) {
    assert.equal(headers.get(ua.name), ua.value);
    assert.equal(headers.get(token.name), token.value);
  }
  const { session } = events.at(-1).result;
  const log = await f.send(
    "GET",
    `/api/chat/sessions/${session.id}/trajectory`,
  );
  assert.equal(log.status, 200);
  assert.doesNotMatch(JSON.stringify(events), /private-header|fixture-key/);
  assert.doesNotMatch(await log.text(), /private-header|fixture-key/);
});

test("供应商草稿与保存后的拉取、连通测试支持自定义请求头，敏感值不回显", async (t) => {
  const { calls, send } = await setup(t);
  const headers = [
    ua,
    token,
    { name: "authorization", value: "Token private-header" },
  ];
  const draft = { ...provider, model: "demo", apiKey: "fixture-key", headers };
  for (const action of ["models", "test"]) {
    const { baseUrl, protocol, apiKey, model } = draft;
    await send(action, {
      baseUrl,
      protocol,
      apiKey,
      headers,
      ...(action === "test" && { model }),
    });
  }
  const { provider: saved } = await send("", {
    ...provider,
    apiKey: draft.apiKey,
    headers,
  });
  assert.deepEqual(saved.headers, [
    ua,
    { name: token.name },
    { name: "authorization" },
  ]);
  assert.deepEqual((await send("")).providers, [saved]);
  await send("test", connection);
  for (const request of calls) {
    for (const { name, value } of headers)
      assert.equal(request.headers.get(name), value);
  }
  const edit = {
    baseUrl: "https://RELAY.test:443/team/v1",
    headers: [{ name: "x-access-token" }, { ...ua, value: "Client/2" }],
  };
  await send("models", { ...connection, ...edit });
  assert.equal(calls.at(-1).headers.get("user-agent"), "Client/2");
  assert.equal(calls.at(-1).headers.get(token.name), token.value);
  assert.equal(calls.at(-1).headers.get("authorization"), "Bearer fixture-key");
  await send("test", connection);
  assert.equal(calls.at(-1).headers.get(ua.name), ua.value);
  await send("", { ...provider, ...edit });
  await send("models", connection);
  assert.equal(calls.at(-1).headers.get(ua.name), "Client/2");
  assert.equal(calls.at(-1).headers.get(token.name), token.value);
  await send("", { ...provider, headers: [] });
  await send("test", connection);
  assert.equal(calls.at(-1).headers.get(token.name), null);
  assert.notEqual(calls.at(-1).headers.get(ua.name), "Client/2");
});

test("已存请求头不随协议、域名、端口或重定向转发，不接受无效或重复字段", async (t) => {
  const { calls, send } = await setup(t);
  await send("", { ...provider, apiKey: "fixture-key", headers: [token, ua] });
  for (const headers of [
    {},
    [null],
    [{ name: "X-Bad Name", value: "1" }],
    [{ name: "X-Token", value: "private-header\r\nInjected: test" }],
    [ua, { name: "USER-agent", value: "duplicate" }],
    [{ name: "X-New" }],
    [{ name: "Host", value: "other.test" }],
    [{ name: "content-length", value: "1" }],
    [{ name: "X-Empty", value: " " }],
    [{ name: "X-Bad", value: 123 }],
  ]) {
    await send("", { ...provider, headers }, 400);
    await send("models", { ...connection, headers }, 400);
    await send("test", { ...connection, headers }, 400);
  }
  assert.equal(calls.length, 0);
  for (const baseUrl of [
    "http://relay.test",
    "https://relay.test:8443",
    "https://other.test",
  ]) {
    const draft = { ...connection, baseUrl, apiKey: "other-key" };
    await send("test", { ...draft, headers: [{ name: token.name }] }, 400);
    await send("models", draft);
    assert.equal(calls.at(-1).headers.get(token.name), null);
    assert.notEqual(calls.at(-1).headers.get(ua.name), ua.value);
  }
  for (const action of ["models", "test"]) {
    const { error } = await send(
      action,
      { ...connection, baseUrl: "https://relay.test/redirect/v1" },
      400,
    );
    assert.match(error, /307/);
  }
  assert.equal(calls.length, 5);
  const moved = await send("", {
    ...provider,
    baseUrl: "https://other.test",
    apiKey: "other-key",
  });
  assert.equal(moved.provider.headers, undefined);
  await send("test", connection);
  assert.equal(calls.at(-1).headers.get(token.name), null);
});
