import assert from "node:assert/strict";
import { test } from "vitest";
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
  const bodies = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      calls.push(request);
      if (request.url.includes("/redirect/"))
        return Response.redirect("https://other.test/redirected", 307);
      if (request.method === "GET")
        return Response.json({ data: [{ id: "demo" }] });
      const body = await request.json();
      bodies.push(body);
      return completion("ok", body);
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
  return { f, calls, bodies, send };
}

test("OpenCode Go 使用订阅地址，聊天和标题共用会话，按量及其他站点不带 Go 请求头", async (t) => {
  const { f, calls, send } = await setup(t);
  const go = "https://opencode.ai/inference/go/openai/v1";
  const paid = "https://opencode.ai/inference/openai/v1";
  await send("", { ...provider, baseUrl: paid, apiKey: "fixture-key" });
  await send("test", connection);
  assert.equal(calls[0].url, paid + "/chat/completions");
  assert.equal(calls[0].headers.get("x-opencode-session"), null);

  const draft = { ...connection, baseUrl: go };
  await send("models", draft);
  assert.equal(calls[1].url, go + "/models");
  assert.equal(calls[1].headers.get("authorization"), "Bearer fixture-key");
  assert.equal(calls[1].headers.get("content-type"), null);
  assert.equal(calls[1].headers.get("x-opencode-session"), null);
  assert.doesNotMatch(calls[1].headers.get("user-agent") ?? "", /four-plans/i);
  await send("test", draft);
  assert.equal(calls[2].url, go + "/chat/completions");
  assert.ok(calls[2].headers.get("x-opencode-session"));
  assert.equal((await send("")).providers[0].baseUrl, paid);

  await send("", { ...provider, baseUrl: go });
  assert.equal((await send("")).providers[0].baseUrl, go);
  const response = await f.send("POST", "/api/chat/send", {
    ...connection,
    model: "demo",
    content: "读书计划",
    includeContext: false,
  });
  assert.equal(response.status, 200);
  const { session } = await response.json();
  assert.equal(calls.length, 5);
  for (const { url, headers } of calls.slice(3)) {
    assert.equal(url, go + "/chat/completions");
    assert.equal(headers.get("x-opencode-session"), session.id);
    assert.match(headers.get("user-agent"), /four-plans/i);
    assert.equal(headers.get("authorization"), "Bearer fixture-key");
  }
  await send("test", { ...draft, headers: [ua] });
  assert.equal(calls.at(-1).headers.get("user-agent"), ua.value);
  await send("test", {
    ...draft,
    baseUrl: go.replace("opencode.ai", "other.test"),
    apiKey: "other-key",
  });
  assert.equal(calls.at(-1).headers.get("x-opencode-session"), null);
});

test("OpenCode Go 保留未编辑的覆盖值，清空后恢复默认鉴权和动态会话", async (t) => {
  const { calls, send } = await setup(t);
  const go = {
    ...provider,
    baseUrl: "https://opencode.ai/inference/go/openai/v1",
  };
  const headers = [
    ua,
    { name: "X-OpenCode-Session", value: "private-header-session" },
    { name: "Authorization", value: "Token private-header-auth" },
    { name: "Content-Type", value: "application/json; charset=utf-8" },
  ];
  await send("", { ...go, apiKey: "fixture-key", headers });
  const [saved] = (await send("")).providers;
  await send("test", {
    ...connection,
    headers: saved.headers.map(({ name }) => ({ name })),
  });
  for (const { name, value } of headers)
    assert.equal(calls[0].headers.get(name), value);

  await send("", { ...go, headers: [] });
  assert.equal((await send("")).providers[0].headers, undefined);
  await send("test", connection);
  await send("test", connection);
  for (const { headers } of calls.slice(1)) {
    assert.equal(headers.get("authorization"), "Bearer fixture-key");
    assert.equal(headers.get("content-type"), "application/json");
    assert.match(headers.get("user-agent"), /^four-plans\//);
    assert.ok(headers.get("x-opencode-session"));
    assert.notEqual(
      headers.get("x-opencode-session"),
      "private-header-session",
    );
  }
  assert.notEqual(
    calls[1].headers.get("x-opencode-session"),
    calls[2].headers.get("x-opencode-session"),
  );
});

test("Anthropic 拉取模型时可覆盖和恢复版本与密钥", async (t) => {
  const { calls, send } = await setup(t);
  const draft = {
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    apiKey: "fixture-key",
  };
  const headers = [
    { name: "Anthropic-Version", value: "2023-01-01" },
    { name: "X-Api-Key", value: "private-header-key" },
  ];
  await send("models", { ...draft, headers });
  await send("models", { ...draft, headers: [] });
  for (const { name, value } of headers)
    assert.equal(calls[0].headers.get(name), value);
  assert.equal(calls[1].headers.get("anthropic-version"), "2023-06-01");
  assert.equal(calls[1].headers.get("x-api-key"), draft.apiKey);
  assert.equal(calls[1].headers.get("authorization"), null);
  assert.equal(calls[1].headers.get("content-type"), null);
});

test("额外请求体随供应商保存和清空，连通测试可临时改写，换站不沿用", async (t) => {
  const { calls, bodies, send } = await setup(t);
  const extraBody = {
    metadata: { tags: ["demo", 2], enabled: false },
    temperature: 0,
    prompt_cache_key: "${sessionId}",
    context: { id: "chat-${sessionId}" },
  };
  const draft = {
    ...provider,
    apiKey: "fixture-key",
    headers: [ua],
    extraBody,
  };
  const { provider: saved } = await send("", draft);
  assert.deepEqual(saved.extraBody, extraBody);
  assert.deepEqual((await send("")).providers, [saved]);
  await send("models", connection);
  assert.equal(calls[0].body, null);
  await send("test", { ...connection, extraBody: { temperature: 0.25 } });
  assert.equal(bodies[0].temperature, 0.25);
  assert.equal(bodies[0].metadata, undefined);
  await send("", { ...provider, name: "更新名称" });
  await send("test", connection);
  assert.equal(calls.at(-1).headers.get(ua.name), ua.value);
  assert.equal(bodies[1].model, provider.defaultModel);
  assert.deepEqual(bodies[1].metadata, extraBody.metadata);
  assert.equal(bodies[1].temperature, 0);
  assert.equal(bodies[1].prompt_cache_key, undefined);
  assert.equal(bodies[1].context, undefined);
  const other = { baseUrl: "https://other.test/v1", apiKey: "other-key" };
  await send("test", { ...connection, ...other });
  assert.equal(bodies[2].metadata, undefined);
  await send("", { ...provider, extraBody: {} });
  await send("test", connection);
  assert.equal(bodies[3].metadata, undefined);
  assert.equal((await send("")).providers[0].extraBody, undefined);
  await send("", draft);
  assert.equal(
    (await send("", { ...provider, ...other })).provider.extraBody,
    undefined,
  );
});

test("额外请求体只接受对象，不能覆盖消息、模型、工具或流式协议", async (t) => {
  const { calls, send } = await setup(t);
  await send("", { ...provider, apiKey: "fixture-key" });
  for (const extraBody of [
    null,
    "foo",
    [],
    { model: "x" },
    { messages: [] },
    { tools: [] },
    { stream: true },
  ]) {
    await send("", { ...provider, extraBody }, 400);
    await send("test", { ...connection, extraBody }, 400);
  }
  assert.equal(calls.length, 0);
});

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
