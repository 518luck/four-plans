import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";

const providersPath = "/api/settings/llm-providers";
const settingsPath = "/api/settings/advice";
const advicePath = "/api/quit/advice";
const deepseek = {
  id: "deepseek",
  name: "DeepSeek",
  protocol: "openai",
  baseUrl: "https://api.deepseek.com",
  defaultModel: "deepseek-chat",
  apiKey: "sk-secret-1234567890",
};
const anthropic = {
  id: "anthropic",
  name: "Anthropic",
  protocol: "anthropic",
  baseUrl: "https://api.anthropic.com",
  defaultModel: "claude-sonnet",
  apiKey: "sk-ant-test-key",
};

async function json(f, method, path, body, status = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

test("LLM provider CRUD requires login and keeps multiple configurations with masked keys", async (t) => {
  const f = await fixture(t);
  for (const [method, path] of [
    ["GET", providersPath],
    ["PUT", providersPath],
    ["DELETE", `${providersPath}/deepseek`],
    ["POST", `${providersPath}/models`],
    ["POST", `${providersPath}/test`],
  ]) {
    assert.equal((await f.send(method, path)).status, 401);
  }
  await f.setup();
  assert.deepEqual(await json(f, "GET", providersPath), { providers: [] });

  const models = [
    { id: "deepseek-chat" },
    { id: "deepseek-reasoner", label: "DeepSeek Reasoner" },
  ];
  const { provider: first, providers } = await json(f, "PUT", providersPath, {
    ...deepseek,
    models,
  });
  assert.deepEqual(first, {
    id: deepseek.id,
    name: deepseek.name,
    protocol: deepseek.protocol,
    baseUrl: deepseek.baseUrl,
    defaultModel: deepseek.defaultModel,
    models,
    hasApiKey: true,
    apiKeyMasked: "sk-****7890",
  });
  assert.deepEqual(providers, [first]);

  const { id: _id, ...custom } = anthropic;
  const { provider: second } = await json(f, "PUT", providersPath, custom);
  assert.ok(second.id && second.id !== first.id);
  assert.equal(second.hasApiKey, true);
  assert.equal(second.apiKeyMasked, "sk-****-key");
  assert.equal(second.apiKey, undefined);
  assert.deepEqual(second.models, [{ id: custom.defaultModel }]);

  const { apiKey: _key, ...existingProvider } = deepseek;
  const renamed = {
    ...existingProvider,
    name: "DeepSeek 备用",
    defaultModel: "deepseek-reasoner",
    models,
  };
  const edited = await json(f, "PUT", providersPath, renamed);
  assert.deepEqual(edited.provider, {
    ...first,
    name: renamed.name,
    defaultModel: renamed.defaultModel,
  });
  assert.deepEqual(await json(f, "GET", providersPath), {
    providers: [edited.provider, second],
  });
  const stored = await f.db
    .prepare("SELECT value FROM settings WHERE key = 'llm_providers'")
    .first("value");
  assert.deepEqual(JSON.parse(stored), [
    { ...renamed, apiKey: deepseek.apiKey },
    { ...custom, id: second.id, models: second.models },
  ]);

  const replaced = await json(f, "PUT", providersPath, {
    ...renamed,
    apiKey: "replacement-4321",
  });
  assert.equal(replaced.provider.apiKeyMasked, "rep****4321");
  const cleared = await json(f, "PUT", providersPath, {
    ...renamed,
    clearApiKey: true,
  });
  assert.equal(cleared.provider.hasApiKey, false);
  assert.equal(cleared.provider.apiKeyMasked, undefined);
  assert.deepEqual(cleared.providers, [cleared.provider, second]);
  assert.deepEqual(await json(f, "DELETE", `${providersPath}/${first.id}`), {
    providers: [second],
  });
  assert.deepEqual(await json(f, "DELETE", `${providersPath}/${second.id}`), {
    providers: [],
  });
  assert.deepEqual(await json(f, "GET", providersPath), { providers: [] });
});

test("provider keys remain bound to their HTTP origin across drafts and saves", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      requests.push(request);
      return Response.json({ data: [] });
    },
  });
  await f.setup();
  const { apiKey, ...fields } = deepseek;
  await json(f, "PUT", providersPath, deepseek);
  const sameOriginUrl = "https://API.DEEPSEEK.COM:443/proxy/v1";
  const sameOrigin = await json(f, "PUT", providersPath, {
    ...fields,
    baseUrl: sameOriginUrl,
  });
  assert.equal(sameOrigin.provider.hasApiKey, true);
  await json(f, "POST", `${providersPath}/models`, {
    providerId: fields.id,
    baseUrl: fields.baseUrl,
  });
  assert.equal(requests[0].headers.get("Authorization"), `Bearer ${apiKey}`);

  const otherUrl = "https://models.example.com/v1";
  for (const baseUrl of [
    otherUrl,
    "http://api.deepseek.com",
    "https://api.deepseek.com:8443",
  ]) {
    for (const route of ["models", "test"]) {
      const result = await json(
        f,
        "POST",
        `${providersPath}/${route}`,
        {
          providerId: fields.id,
          baseUrl,
        },
        400,
      );
      assert.match(result.error, /API Key/);
    }
  }
  assert.equal(requests.length, 1);
  await json(f, "POST", `${providersPath}/models`, {
    providerId: fields.id,
    baseUrl: otherUrl,
    apiKey: "new-fixture-key",
  });
  assert.equal(
    requests.at(-1).headers.get("Authorization"),
    "Bearer new-fixture-key",
  );
  const moved = await json(f, "PUT", providersPath, {
    ...fields,
    baseUrl: otherUrl,
  });
  assert.equal(moved.provider.hasApiKey, false);
  const back = await json(f, "PUT", providersPath, fields);
  assert.equal(back.provider.hasApiKey, false);
  const replaced = await json(f, "PUT", providersPath, {
    ...fields,
    baseUrl: otherUrl,
    apiKey: "new-fixture-key",
  });
  assert.equal(replaced.provider.apiKeyMasked, "new****-key");

  // An existing draft may contain a key without a service URL.
  await f.db
    .prepare(
      "UPDATE settings SET value = json_set(value, '$[0].baseUrl', '') WHERE key = 'llm_providers'",
    )
    .run();
  const unbound = await json(
    f,
    "POST",
    `${providersPath}/models`,
    { providerId: fields.id, baseUrl: otherUrl },
    400,
  );
  assert.match(unbound.error, /API Key/);
  const newlyBound = await json(f, "PUT", providersPath, {
    ...fields,
    baseUrl: otherUrl,
  });
  assert.equal(newlyBound.provider.hasApiKey, false);
});

test("model discovery supports Gemini, DeepSeek fallback and Anthropic with saved keys", async (t) => {
  const requests = [];
  const gemini = "https://generativelanguage.googleapis.com/v1beta/openai";
  const deepseekModels = [{ id: "deepseek-chat", label: "DeepSeek Chat" }];
  const claudeModels = [{ id: "claude-sonnet", label: "Claude Sonnet" }];
  const f = await fixture(t, {
    outboundService: async (request) => {
      requests.push(request);
      if (request.url === `${deepseek.baseUrl}/v1/models`) {
        return new Response(null, { status: 404 });
      }
      if (request.url === `${deepseek.baseUrl}/models`) {
        return Response.json([{ id: "deepseek-chat", name: "DeepSeek Chat" }]);
      }
      if (request.url === `${anthropic.baseUrl}/v1/models`) {
        return Response.json({
          data: [
            {
              id: "claude-sonnet",
              display_name: "Claude Sonnet",
              name: "Sonnet",
            },
          ],
        });
      }
      return Response.json({
        data: [
          { id: " gemini-flash ", name: "Gemini Flash" },
          { id: "gemini-flash" },
          { id: "gemini-pro", name: "gemini-pro" },
          { id: "  " },
          { id: 12 },
          null,
          ...Array.from({ length: 200 }, (_, i) => ({
            id: `gemini-${i}`,
            name: `Gemini model ${i} – published model description ${"x".repeat(60)}`,
          })),
        ],
      });
    },
  });
  await f.setup();
  await json(f, "PUT", providersPath, deepseek);
  await json(f, "PUT", providersPath, anthropic);

  const path = `${providersPath}/models`;
  const { models } = await json(f, "POST", path, {
    baseUrl: `${gemini}/chat/completions/?route=default`,
    apiKey: "gemini-test-key",
  });
  assert.equal(models.length, 200);
  assert.deepEqual(models.slice(0, 2), [
    { id: "gemini-flash", label: "Gemini Flash" },
    { id: "gemini-pro" },
  ]);
  assert.equal(models.at(-1).id, "gemini-197");
  assert.ok(JSON.stringify(models).length > 16384);
  const { provider } = await json(f, "PUT", providersPath, {
    id: "gemini",
    name: "Google Gemini",
    baseUrl: gemini,
    apiKey: "gemini-test-key",
    defaultModel: "gemini-pro",
    models,
  });
  assert.deepEqual(provider.models, models);

  assert.deepEqual(await json(f, "POST", path, { providerId: deepseek.id }), {
    models: deepseekModels,
  });
  assert.deepEqual(await json(f, "POST", path, { providerId: anthropic.id }), {
    models: claudeModels,
  });
  assert.deepEqual(
    await json(f, "POST", path, {
      providerId: anthropic.id,
      baseUrl: `${anthropic.baseUrl}/v1/messages`,
      apiKey: "new-claude-key",
    }),
    { models: claudeModels },
  );
  assert.deepEqual(
    requests.map(({ url, method }) => [url, method]),
    [
      [`${gemini}/models?route=default`, "GET"],
      [`${deepseek.baseUrl}/v1/models`, "GET"],
      [`${deepseek.baseUrl}/models`, "GET"],
      [`${anthropic.baseUrl}/v1/models`, "GET"],
      [`${anthropic.baseUrl}/v1/models`, "GET"],
    ],
  );
  assert.equal(
    requests[0].headers.get("Authorization"),
    "Bearer gemini-test-key",
  );
  for (const request of requests.slice(1, 3)) {
    assert.equal(
      request.headers.get("Authorization"),
      `Bearer ${deepseek.apiKey}`,
    );
  }
  for (const [i, key] of [anthropic.apiKey, "new-claude-key"].entries()) {
    const { headers } = requests[i + 3];
    assert.equal(headers.get("x-api-key"), key);
    assert.equal(headers.get("anthropic-version"), "2023-06-01");
    assert.equal(headers.get("Authorization"), null);
  }
});

test("provider connection tests validate nonempty text and use the requested protocol", async (t) => {
  const requests = [];
  const gemini = "https://generativelanguage.googleapis.com/v1beta/openai";
  let empty = false;
  const f = await fixture(t, {
    outboundService: async (request) => {
      requests.push({
        url: request.url,
        headers: request.headers,
        body: await request.json(),
      });
      if (new URL(request.url).pathname.endsWith("/messages")) {
        return Response.json({
          content: [
            { type: "thinking", thinking: "ignore" },
            { type: "text", text: "  连通了。  " },
          ],
        });
      }
      return Response.json({
        choices: [
          {
            message: {
              content: empty
                ? "  "
                : [
                    { type: "text", text: "  连接" },
                    { type: "reasoning", text: "ignore" },
                    null,
                    { type: "text", text: 123 },
                    { type: "text", text: "正常。  " },
                  ],
            },
          },
        ],
      });
    },
  });
  await f.setup();
  await json(f, "PUT", providersPath, anthropic);
  const path = `${providersPath}/test`;
  const invalid = await json(f, "POST", path, { protocol: "unknown" }, 400);
  assert.match(invalid.error, /协议/);
  assert.match(
    (await json(f, "POST", path, { providerId: "missing" }, 404)).error,
    /不存在/,
  );
  assert.match(
    (await json(f, "POST", path, { baseUrl: gemini, apiKey: "draft-key" }, 400))
      .error,
    /默认模型/,
  );

  const endpoint = `${gemini}/chat/completions`;
  for (const [baseUrl, expected] of [
    [gemini, endpoint],
    [`${endpoint}?route=default`, `${endpoint}?route=default`],
  ]) {
    assert.deepEqual(
      await json(f, "POST", path, {
        baseUrl,
        model: "gemini-flash",
        apiKey: "draft-key",
      }),
      {
        status: "ok",
        reply: "连接正常。",
      },
    );
    const request = requests.at(-1);
    assert.equal(request.url, expected);
    assert.equal(request.headers.get("Authorization"), "Bearer draft-key");
    assert.equal(request.body.model, "gemini-flash");
    assert.deepEqual(
      request.body.messages.map(({ role }) => role),
      ["system", "user"],
    );
  }

  await json(f, "POST", path, {
    baseUrl: "https://models.example.com",
    model: "o3",
    apiKey: "fixture-key",
  });
  assert.equal(requests.at(-1).body.max_completion_tokens, 64 + 2048);
  assert.equal(requests.at(-1).body.reasoning_effort, "low");

  assert.deepEqual(await json(f, "POST", path, { providerId: anthropic.id }), {
    status: "ok",
    reply: "连通了。",
  });
  const request = requests.at(-1);
  assert.equal(request.url, `${anthropic.baseUrl}/v1/messages`);
  assert.equal(request.headers.get("x-api-key"), anthropic.apiKey);
  assert.equal(request.headers.get("anthropic-version"), "2023-06-01");
  assert.equal(request.body.model, anthropic.defaultModel);
  assert.match(request.body.system, /连通性测试/);
  assert.equal(request.body.max_tokens, 64);
  assert.equal(Object.hasOwn(request.body, "temperature"), false);

  empty = true;
  const response = await json(
    f,
    "POST",
    path,
    { baseUrl: gemini, model: "gemini-flash", apiKey: "draft-key" },
    400,
  );
  assert.equal(response.code, "ai_empty");
});

test("model discovery validates connection fields and reports upstream errors", async (t) => {
  const requests = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      requests.push(request.url);
      return new Response("upstream error", {
        status: new URL(request.url).pathname.startsWith("/proxy") ? 404 : 401,
      });
    },
  });
  await f.setup();

  const url = "https://models.example.com";
  for (const [draft, message] of [
    [{ apiKey: "test-key" }, /模型 API 地址/],
    [{ baseUrl: url }, /API Key/],
    [{ baseUrl: url, apiKey: "test-key" }, /HTTP 401.*检查 API Key/],
    [
      { baseUrl: `${url}/proxy/v1`, apiKey: "test-key" },
      /HTTP 404.*支持模型列表/,
    ],
  ]) {
    const response = await json(
      f,
      "POST",
      `${providersPath}/models`,
      draft,
      400,
    );
    assert.match(response.error, message);
  }
  assert.deepEqual(requests, [`${url}/v1/models`, `${url}/proxy/v1/models`]);
});

test("quit advice binds configured providers and models, falls back and keeps favorites", async (t) => {
  const requests = [];
  let upstreamStatus = 200;
  const reply = "先停下来， 喝杯水再决定。";
  const f = await fixture(t, {
    outboundService: async (request) => {
      requests.push({
        url: request.url,
        headers: request.headers,
        body: await request.json(),
      });
      if (upstreamStatus !== 200)
        return new Response("upstream error", { status: upstreamStatus });
      if (request.headers.has("x-api-key")) {
        return Response.json({
          content: [
            { type: "text", text: "  「先停下来，" },
            { type: "thinking", thinking: "ignore" },
            { type: "text", text: "\n喝杯水再决定。」  " },
          ],
        });
      }
      return Response.json({ choices: [{ message: { content: reply } }] });
    },
  });
  for (const [method, path] of [
    ["GET", settingsPath],
    ["PUT", settingsPath],
    ["POST", `${settingsPath}/test`],
    ["POST", advicePath],
  ]) {
    assert.equal((await f.send(method, path)).status, 401);
  }
  await f.setup();
  assert.deepEqual(await json(f, "GET", settingsPath), {
    enabled: false,
    providerId: "",
    model: "",
  });
  const builtin = await json(f, "POST", advicePath, {});
  assert.equal(builtin.source, "builtin");
  const nextBuiltin = await json(f, "POST", advicePath, {
    excludeText: builtin.text,
  });
  assert.equal(nextBuiltin.source, "builtin");
  assert.notEqual(nextBuiltin.text, builtin.text);

  await json(
    f,
    "PUT",
    settingsPath,
    { enabled: true, providerId: deepseek.id },
    400,
  );
  await json(f, "POST", `${settingsPath}/test`, {}, 400);
  const { apiKey, ...unkeyed } = deepseek;
  await json(f, "PUT", providersPath, unkeyed);
  await json(
    f,
    "PUT",
    settingsPath,
    { enabled: true, providerId: deepseek.id },
    400,
  );
  await json(f, "PUT", providersPath, { ...deepseek, defaultModel: "" });
  await json(
    f,
    "PUT",
    settingsPath,
    { enabled: true, providerId: deepseek.id },
    400,
  );
  await json(f, "PUT", providersPath, anthropic);

  const binding = {
    enabled: true,
    providerId: deepseek.id,
    model: "deepseek-reasoner",
  };
  assert.deepEqual(await json(f, "PUT", settingsPath, binding), binding);
  assert.deepEqual(await json(f, "GET", settingsPath), binding);
  const stored = await f.db
    .prepare("SELECT value FROM settings WHERE key = 'quit_advice_settings'")
    .first("value");
  assert.deepEqual(JSON.parse(stored), binding);
  await json(f, "PUT", "/api/quit/profile", {
    startedAt: "2026-10-11T01:00:00Z",
    cigarettesPerDay: 20,
    pricePerPack: 25,
    cigarettesPerPack: 20,
  });
  await json(
    f,
    "POST",
    "/api/quit/events",
    { kind: "craving", triggerTag: "饭后习惯" },
    201,
  );

  const preview = await json(f, "POST", `${settingsPath}/test`, {});
  assert.equal(preview.status, "ok");
  assert.equal(preview.advice.text, reply);
  const chat = requests.at(-1);
  assert.equal(chat.url, `${deepseek.baseUrl}/v1/chat/completions`);
  assert.equal(chat.headers.get("Authorization"), `Bearer ${apiKey}`);
  assert.equal(chat.body.model, binding.model);
  assert.equal(chat.body.temperature, 0.9);
  assert.match(chat.body.messages[1].content, /2 天/);
  assert.match(chat.body.messages[1].content, /饭后习惯/);

  const { advice: draft } = await json(f, "POST", `${settingsPath}/test`, {
    providerId: anthropic.id,
  });
  assert.equal(draft.model, anthropic.defaultModel);
  assert.equal(draft.text, reply);
  assert.deepEqual(await json(f, "GET", settingsPath), binding);

  for (const model of ["o3", "openai/o4-mini-2025-04-16"]) {
    await json(f, "POST", `${settingsPath}/test`, {
      providerId: deepseek.id,
      model,
    });
    const { body } = requests.at(-1);
    assert.equal(body.max_completion_tokens, 180 + 2048);
    assert.equal(body.reasoning_effort, "low");
    assert.equal(Object.hasOwn(body, "max_tokens"), false);
    assert.equal(Object.hasOwn(body, "temperature"), false);
    assert.equal(body.messages[0].role, "developer");
  }

  const liveOpenAi = await json(f, "POST", advicePath, {
    excludeText: "旧的劝告",
  });
  assert.equal(liveOpenAi.source, "ai");
  assert.equal(liveOpenAi.model, binding.model);
  assert.match(requests.at(-1).body.messages[1].content, /旧的劝告/);

  await json(f, "PUT", settingsPath, {
    enabled: true,
    providerId: anthropic.id,
    model: "",
  });
  const live = await json(f, "POST", advicePath, { excludeText: "上一条劝告" });
  assert.equal(live.source, "ai");
  assert.equal(live.model, anthropic.defaultModel);
  assert.equal(live.text, reply);
  const messages = requests.at(-1);
  assert.equal(messages.url, `${anthropic.baseUrl}/v1/messages`);
  assert.equal(messages.headers.get("x-api-key"), anthropic.apiKey);
  assert.equal(messages.headers.get("Authorization"), null);
  assert.equal(messages.body.max_tokens, 180);
  assert.equal(Object.hasOwn(messages.body, "temperature"), false);
  assert.match(messages.body.system, /戒烟陪伴顾问/);
  assert.match(messages.body.messages[0].content, /上一条劝告/);

  upstreamStatus = 500;
  const failed = await json(f, "POST", advicePath, {});
  assert.equal(failed.source, "builtin");
  assert.ok(failed.fallbackReason);
  assert.equal(
    (await json(f, "POST", `${settingsPath}/test`, {}, 400)).code,
    "ai_failed",
  );

  const favorite = {
    text: live.text,
    category: live.category,
    source: live.source,
  };
  const { favorites } = await json(
    f,
    "POST",
    `${advicePath}/favorites`,
    favorite,
    201,
  );
  assert.equal(favorites.length, 1);
  assert.deepEqual(
    (await json(f, "POST", `${advicePath}/favorites`, favorite, 201)).favorites,
    favorites,
  );
  const quitState = await json(f, "GET", "/api/quit");
  assert.equal(quitState.aiEnabled, true);
  assert.deepEqual(quitState.favorites, favorites);
  const favoritePath = `${advicePath}/favorites/${favorites[0].id}`;
  assert.deepEqual((await json(f, "DELETE", favoritePath)).favorites, []);
  assert.equal((await f.send("DELETE", favoritePath)).status, 404);

  const count = requests.length;
  await json(f, "PUT", providersPath, { ...anthropic, clearApiKey: true });
  assert.equal((await json(f, "POST", advicePath, {})).source, "builtin");
  await json(f, "DELETE", `${providersPath}/${anthropic.id}`);
  assert.equal((await json(f, "POST", advicePath, {})).source, "builtin");
  assert.equal((await json(f, "GET", "/api/quit")).aiEnabled, false);
  assert.equal(requests.length, count);
});
