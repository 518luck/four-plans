import { test } from "vitest";
import assert from "node:assert/strict";
import { join } from "node:path";
import { fixture, workerModules } from "./fixture.mjs";
import { completion, disableChatTitles } from "./chat-fixture.mjs";

const path = "/api/settings/llm-providers";
const route = { provider: "my-llm_2", model: "demo" };
const provider = {
  id: route.provider,
  name: "模型供应商",
  protocol: "openai",
  baseUrl: "https://gateway.test/proxy/v1/chat/completions",
  apiKey: "fixture-secret",
  defaultModel: route.model,
  models: [
    { id: "demo", label: "对话", contextWindow: 65536, maxOutputTokens: 8192 },
    { id: "tts-1" },
    { id: "text-embedding-3-small" },
    { id: "deepseek-v4-flash" },
  ],
};

async function setup(
  t,
  respond = (body) =>
    completion("成功", body, [], { prompt_tokens: 11, completion_tokens: 2 }),
) {
  const calls = [];
  const f = await fixture(t, {
    modules: [
      { type: "ESModule", path: join(import.meta.dirname, "query-worker.mjs") },
      ...workerModules,
    ],
    outboundService: async (req) => {
      const body = await req.json();
      calls.push({
        url: req.url,
        key: req.headers.get("authorization") ?? req.headers.get("x-api-key"),
        agent: req.headers.get("user-agent"),
        project: req.headers.get("x-project-id"),
        body,
      });
      return respond(body);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  async function save(data = provider) {
    const response = await f.send("PUT", path, data);
    assert.equal(response.status, 200, await response.text());
  }
  async function invoke(data = {}) {
    const ns = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
    const stub = ns.get(ns.idFromName("user:1"));
    const response = await stub.fetch("https://local.test/llm", {
      method: "POST",
      body: JSON.stringify(data),
    });
    const text = await response.text();
    assert.equal(response.status, 200, text);
    assert.doesNotMatch(text, /fixture-secret/);
    return JSON.parse(text);
  }
  return { f, calls, save, invoke };
}

test("DSH LLM 从 D1 注册文本模型，使用官方流式适配器和实时密钥", async (t) => {
  const { calls, invoke, save, f } = await setup(t);
  assert.deepEqual(await invoke(), []);
  await save();
  assert.deepEqual(
    (await invoke()).map((p) => p.id),
    [route.provider],
  );
  const { info, models } = await invoke({ ...route, action: "models" });
  assert.deepEqual(
    models.map((m) => m.id),
    ["demo", "deepseek-v4-flash"],
  );
  assert.equal(info.context.contextWindow, 65536);
  assert.equal(info.defaultMaxTokens, 8192);
  const result = await invoke(route);
  assert.equal(
    result.chunks?.at(-1).reason.kind,
    "stop",
    JSON.stringify(result).slice(0, 800),
  );
  assert.equal(result.chunks.find((c) => c.type === "text-delta").text, "成功");
  assert.ok(result.chunks.some((c) => c.type === "usage"));
  assert.equal(calls[0].url, provider.baseUrl);
  assert.equal(calls[0].key, "Bearer fixture-secret");
  assert.equal(calls[0].body.max_tokens, 8192);
  await save({ ...provider, apiKey: "fixture-secret-two" });
  await invoke(route);
  assert.equal(calls[1].key, "Bearer fixture-secret-two");
  await save({ ...provider, apiKey: "", clearApiKey: true });
  assert.deepEqual(await invoke(), []);
  await save();
  assert.equal(
    (await f.send("DELETE", path + "/" + route.provider)).status,
    200,
  );
  assert.deepEqual(await invoke(), []);
  assert.equal(calls.length, 2);
});

test("DSH LLM 自定义请求头覆盖 SDK 默认值，同一端点更新和清空后立即生效", async (t) => {
  const { save, invoke, calls } = await setup(t);
  await save({
    ...provider,
    headers: [
      { name: "User-Agent", value: "RelayClient/1" },
      { name: "X-Project-ID", value: "fixture-secret-project" },
    ],
  });
  await invoke({ ...route, action: "native" });
  assert.equal(calls[0].agent, "RelayClient/1");
  assert.equal(calls[0].project, "fixture-secret-project");
  assert.equal(calls[0].key, "Bearer fixture-secret");

  await save({
    ...provider,
    headers: [
      { name: "user-agent", value: "RelayClient/2" },
      { name: "Authorization", value: "Token fixture-secret-custom" },
    ],
  });
  await invoke(route);
  assert.equal(calls[1].agent, "RelayClient/2");
  assert.equal(calls[1].project, null);
  assert.equal(calls[1].key, "Token fixture-secret-custom");

  await save({ ...provider, headers: [] });
  await invoke(route);
  assert.doesNotMatch(calls[2].agent, /RelayClient/);
  assert.equal(calls[2].key, "Bearer fixture-secret");
});

test("DSH LLM 按当前会话合并额外请求体，更新和清空后立即生效", async (t) => {
  const { save, invoke, calls } = await setup(t);
  await save({
    ...provider,
    headers: [{ name: "User-Agent", value: "RelayClient/1" }],
    extraBody: { prompt_cache_key: "${sessionId}", metadata: { tier: 1 } },
  });
  const result = await invoke({ ...route, action: "controller" });
  assert.ok(result.sessionId);
  assert.equal(calls[0].body.prompt_cache_key, result.sessionId);
  assert.equal(calls[0].body.metadata.tier, 1);
  assert.equal(calls[0].body.model, route.model);
  assert.equal(calls[0].agent, "RelayClient/1");

  await save({
    ...provider,
    extraBody: { prompt_cache_key: "chat-${sessionId}", metadata: { tier: 2 } },
  });
  await invoke({ ...route, action: "native" });
  assert.equal(calls[1].body.prompt_cache_key, "chat-native");
  assert.equal(calls[1].body.metadata.tier, 2);

  await invoke(route);
  assert.equal(calls[2].body.prompt_cache_key, undefined);
  assert.equal(calls[2].body.metadata.tier, 2);

  await save({ ...provider, extraBody: {} });
  await invoke(route);
  assert.equal(calls[3].body.prompt_cache_key, undefined);
  assert.equal(calls[3].body.metadata, undefined);
});

test("聊天和多云对话的额外请求体使用 D1 会话 ID", async (t) => {
  const { save, f, calls } = await setup(t);
  await save({
    ...provider,
    extraBody: { prompt_cache_key: "fixture-secret-${sessionId}" },
  });
  const send = async (space) => {
    const response = await f.send("POST", "/api/chat/send", {
      space,
      providerId: provider.id,
      model: route.model,
      content: "你好",
      includeContext: false,
    });
    const text = await response.text();
    assert.equal(response.status, 200, text);
    assert.doesNotMatch(text, /fixture-secret/);
    return JSON.parse(text).session.id;
  };
  const chat = await send("chat");
  const mascot = await send("mascot");
  assert.notEqual(chat, mascot);
  assert.deepEqual(
    calls.map(({ body }) => body.prompt_cache_key),
    [chat, mascot].map((id) => "fixture-secret-" + id),
  );
  const trace = await f.send("GET", `/api/chat/sessions/${chat}/trajectory`);
  assert.equal(trace.status, 200);
  assert.doesNotMatch(await trace.text(), /fixture-secret|prompt_cache_key/);
});

test("DSH LLM 不随重定向转发供应商请求头", async (t) => {
  const { save, invoke, calls } = await setup(t, () =>
    Response.redirect("https://other.test/redirect", 307),
  );
  await save({
    ...provider,
    headers: [{ name: "X-Project-ID", value: "fixture-secret-project" }],
  });
  const { chunks } = await invoke(route);
  assert.equal(chunks.at(-1).reason.kind, "error");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, provider.baseUrl);
});

test("DSH LLM 通过官方模型校验、思考强度和工具调用路径，拒绝未声明的强度", async (t) => {
  const tool = {
    name: "lookup",
    description: "查询",
    parameters: { type: "object", properties: { q: { type: "string" } } },
  };
  const { save, invoke, calls } = await setup(t, (body) =>
    completion("", body, [{ name: "lookup", args: { q: "测试" } }]),
  );
  await save();
  const input = { ...route, model: "deepseek-v4-flash", tools: [tool] };
  const invalid = await invoke({ ...input, reasoningEffort: "medium" });
  assert.equal(invalid.code, "UNSUPPORTED_REASONING_EFFORT");
  assert.equal(calls.length, 0);
  const { chunks } = await invoke({ ...input, reasoningEffort: "high" });
  assert.equal(
    chunks.at(-1).reason.kind,
    "tool-calls",
    JSON.stringify(chunks).slice(0, 760),
  );
  const call = chunks.find((c) => c.type === "block-end").block;
  assert.equal(call.name, "lookup");
  assert.deepEqual(JSON.parse(call.arguments), { q: "测试" });
  assert.equal(calls[0].body.tools[0].function.name, "lookup");
  assert.equal(calls[0].body.thinking.type, "enabled");
  assert.equal(calls[0].body.reasoning_effort, "high");
  await invoke({ ...input, reasoningEffort: "off" });
  assert.equal(calls[1].body.thinking.type, "disabled");
  assert.equal(calls.length, 2);
});

test("DSH LLM 热更新到 Anthropic，保留完整端点和请求参数", async (t) => {
  const { save, invoke, calls } = await setup(t, (body) => {
    const events = [
      {
        type: "message_start",
        message: {
          id: "reply",
          model: body.model,
          usage: { input_tokens: 5, output_tokens: 0 },
        },
      },
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "新答复" },
      },
      { type: "content_block_stop", index: 0 },
      {
        type: "message_delta",
        delta: { stop_reason: "end_turn" },
        usage: { output_tokens: 3 },
      },
      { type: "message_stop" },
    ];
    return new Response(
      events
        .map(
          (e) => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n",
        )
        .join(""),
      { headers: { "Content-Type": "text/event-stream" } },
    );
  });
  await save();
  await invoke();
  const baseUrl = "https://new.test/gateway/v1/messages?revision=2";
  await save({
    ...provider,
    apiKey: "fixture-secret-anthropic",
    baseUrl,
    protocol: "anthropic",
    headers: [{ name: "User-Agent", value: "RelayClient/3" }],
    extraBody: { metadata: { user_id: "workspace-1" } },
    models: [{ id: "demo", contextWindow: 32000, maxOutputTokens: 1024 }],
  });
  const { info } = await invoke({ ...route, action: "models" });
  assert.equal(info.context.contextWindow, 32000);
  const reply = await invoke(route);
  assert.equal(
    reply.chunks?.at(-1).reason.kind,
    "stop",
    JSON.stringify(reply).slice(0, 670),
  );
  assert.equal(
    reply.chunks.find((c) => c.type === "text-delta").text,
    "新答复",
  );
  assert.equal(calls[0].key, "fixture-secret-anthropic");
  assert.equal(calls[0].agent, "RelayClient/3");
  assert.equal(calls[0].body.metadata.user_id, "workspace-1");
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, "/gateway/v1/messages");
  assert.equal(url.searchParams.get("revision"), "2");
  assert.equal(url.searchParams.get("beta"), "true");
  assert.equal(calls.length, 1);
});

test("DSH LLM 上游拒绝请求时返回一次终止错误，不另起模型请求", async (t) => {
  const { save, invoke, calls } = await setup(t, () =>
    Response.json({ error: { message: "unauthorized" } }, { status: 401 }),
  );
  await save();
  const { chunks } = await invoke(route);
  assert.equal(chunks.at(-1).type, "finish");
  assert.equal(chunks.at(-1).reason.kind, "error");
  assert.equal(chunks.filter((c) => c.type === "finish").length, 1);
  assert.equal(calls.length, 1);
});

test("DSH LLM 在原生 AgentLoop 中完成模型调用并写入 SessionQuery", async (t) => {
  const { save, invoke, calls } = await setup(t);
  await save();
  const result = await invoke({ ...route, action: "native" });
  assert.equal(
    result.reason?.kind,
    "completed",
    JSON.stringify(result).slice(0, 500),
  );
  assert.equal(result.content[0].text, "成功");
  assert.equal(calls.length, 1);
});

test(
  "DSH LLM 读取首段后中止当前流，不再分发迟到内容",
  { timeout: 10000 },
  async (t) => {
    const gate = Promise.withResolvers();
    t.onTestFinished(() => gate.resolve());
    const { save, invoke, calls } = await setup(
      t,
      () =>
        new Response(
          new ReadableStream({
            async start(c) {
              const send = (text) =>
                c.enqueue(
                  new TextEncoder().encode(
                    "data: " +
                      JSON.stringify({
                        choices: [{ index: 0, delta: { content: text } }],
                      }) +
                      "\n\n",
                  ),
                );
              send("开头");
              await gate.promise;
              if (c.desiredSize !== null) {
                send("迟到");
                c.close();
              }
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    await save();
    const result = await invoke({ ...route, action: "abort" });
    gate.resolve();
    assert.equal(
      result.chunks?.at(-1).reason.kind,
      "aborted",
      JSON.stringify(result).slice(0, 600),
    );
    assert.doesNotMatch(JSON.stringify(result), /迟到/);
    assert.equal(calls.length, 1);
  },
);

test("DSH LLM 账号默认关闭思考时可从原生 Agent 发送并在宿主重建后恢复", async (t) => {
  const { save, invoke, calls, f } = await setup(t);
  const model = "deepseek-v4-flash";
  await save();
  const ns = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
  const stub = ns.get(ns.idFromName("user:1"));
  const choice = { provider: provider.id, model, reasoningEffort: "off" };
  const saved = await stub.fetch("https://local.test/agent?id=test", {
    method: "POST",
    body: JSON.stringify([choice]),
  });
  assert.deepEqual((await saved.json()).defaults, choice);
  await f.now("2026-10-13T01:01:00Z");
  const result = await invoke({ action: "native" });
  assert.equal(result.reason?.kind, "completed");
  assert.equal(calls[0].body.model, model);
  assert.equal(calls[0].body.thinking.type, "disabled");
  assert.equal(calls.length, 1);
});

test(
  "DSH Session Controller 经网关原生发送，重复请求不重跑并从已完成轮次分支",
  { timeout: 10000 },
  async (t) => {
    const { save, invoke, calls } = await setup(t);
    await save();
    const result = await invoke({ ...route, action: "controller" });
    assert.equal(result.reason, "idle");
    assert.equal(result.content[0].text, "成功");
    assert.equal(result.cursor, result.replay);
    assert.ok(result.fork);
    assert.deepEqual(
      new Set(result.matches),
      new Set([result.sessionId, result.fork]),
    );
    assert.equal(calls.length, 1);
  },
);
