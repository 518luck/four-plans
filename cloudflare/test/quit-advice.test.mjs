import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import { LLM_PROVIDERS } from "../../web/src/llmProviders.ts";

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
    models: models.map((model) => ({ ...model, catalogContextWindow: 1_000_000 })),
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
  const deepseekModels = [{
    id: "deepseek-chat",
    label: "DeepSeek Chat",
    contextWindow: 1_000_000,
    maxOutputTokens: 384_000,
  }];
  const claudeModels = [{
    id: "claude-sonnet",
    label: "Claude Sonnet",
    inputTokenLimit: 200_000,
    maxOutputTokens: 64_000,
  }];
  const f = await fixture(t, {
    outboundService: async (request) => {
      requests.push(request);
      if (request.url === `${deepseek.baseUrl}/models`) {
        return new Response(null, { status: 404 });
      }
      if (request.url === `${deepseek.baseUrl}/v1/models`) {
        return Response.json([{
          id: "deepseek-chat",
          name: "DeepSeek Chat",
          context_window: 1_000_000,
          max_output_tokens: 384_000,
        }]);
      }
      if (request.url === `${anthropic.baseUrl}/v1/models`) {
        return Response.json({
          data: [
            {
              id: "claude-sonnet",
              display_name: "Claude Sonnet",
              name: "Sonnet",
              max_input_tokens: 200_000,
              max_tokens: 64_000,
            },
          ],
        });
      }
      return Response.json({
        data: [
          { id: " gemini-flash ", name: "Gemini Flash" },
          { id: "gemini-flash" },
          { id: "gemini-pro", name: "gemini-pro", context_window: 0, max_output_tokens: -1 },
          { id: "  " },
          { id: 12 },
          null,
          ...Array.from({ length: 1000 }, (_, i) => ({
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
  assert.equal(models.length, 1002);
  assert.deepEqual(models.slice(0, 2), [
    { id: "gemini-flash", label: "Gemini Flash" },
    { id: "gemini-pro" },
  ]);
  assert.equal(models.at(-1).id, "gemini-999");
  assert.ok(JSON.stringify(models).length > 128 * 1024);
  const { provider } = await json(f, "PUT", providersPath, {
    id: "gemini",
    name: "Google Gemini",
    baseUrl: gemini,
    apiKey: "gemini-test-key",
    defaultModel: "gemini-pro",
    models,
  });
  assert.deepEqual(provider.models, models);
  const { providers } = await json(f, "GET", providersPath);
  assert.deepEqual(providers.find((p) => p.id === "gemini").models, models);

  assert.deepEqual(await json(f, "POST", path, { providerId: deepseek.id }), {
    models: deepseekModels,
  });
  const saved = await json(f, "PUT", providersPath, {
    ...deepseek,
    defaultModel: deepseekModels[0].id,
    models: deepseekModels,
  });
  assert.deepEqual(saved.provider.models, deepseekModels);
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
      [`${deepseek.baseUrl}/models`, "GET"],
      [`${deepseek.baseUrl}/v1/models`, "GET"],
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

test("preset text models have reference windows when a list returns only IDs", async (t) => {
  const f = await fixture(t, {
    outboundService: async (request) => {
      const preset = LLM_PROVIDERS.find(
        ({ baseUrl }) => new URL(baseUrl).origin === new URL(request.url).origin,
      );
      return Response.json({ data: preset.models.map((id) => ({ id })) });
    },
  });
  await f.setup();
  for (const { baseUrl, models, protocol } of LLM_PROVIDERS) {
    if (!models.length) continue;
    const result = await json(f, "POST", providersPath + "/models", {
      baseUrl,
      protocol,
      apiKey: "fixture-key",
    });
    assert.deepEqual(result.models.map(({ id }) => id), models);
    for (const option of result.models) {
      assert.ok(option.catalogContextWindow > 0, option.id);
      assert.equal(option.contextWindow, undefined);
    }
  }
});

test("discovery distinguishes context windows from input and output limits", async (t) => {
  const f = await fixture(t, {
    outboundService: async (request) => {
      if (request.url === "https://api.deepseek.com/models")
        return Response.json({
          data: [{ id: "deepseek-flash", context_window: 1_048_576 }],
        });
      if (request.url === "https://openrouter.ai/api/v1/models")
        return Response.json({
          data: [
            ...Array.from({ length: 210 }, (_, i) => ({ id: "model-" + i })),
            { id: "openai/gpt-4o-mini", context_length: 120_000 },
          ],
        });
      if (request.url.includes("googleapis.com"))
        return Response.json({
          models: [{
            name: "models/new-gemini",
            displayName: "New Gemini",
            inputTokenLimit: 32_000,
            outputTokenLimit: 8_000,
          }],
        });
      return Response.json({
        data: [
          { id: "mistral", max_context_length: 64_000 },
          { id: "router", top_provider: { context_length: 16_384 } },
          { id: "small", max_context_tokens: 0, max_input_tokens: 4_096 },
        ],
      });
    },
  });
  await f.setup();
  const discover = async (baseUrl) =>
    (await json(f, "POST", providersPath + "/models", {
      baseUrl,
      apiKey: "fixture-key",
    })).models;
  assert.deepEqual(await discover(deepseek.baseUrl), [
    { id: "deepseek-flash", contextWindow: 1_048_576 },
  ]);
  assert.deepEqual(await discover("https://generativelanguage.googleapis.com/v1beta"), [
    { id: "new-gemini", label: "New Gemini", inputTokenLimit: 32_000, maxOutputTokens: 8_000 },
  ]);
  assert.deepEqual(await discover("https://models.test"), [
    { id: "mistral", contextWindow: 64_000 },
    { id: "router", contextWindow: 16_384 },
    { id: "small", inputTokenLimit: 4_096 },
  ]);
  await json(f, "PUT", providersPath, {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    apiKey: "fixture-key",
  });
  const { models } = await json(f, "POST", providersPath + "/models", {
    providerId: "openrouter",
  });
  assert.equal(models.length, 211);
  assert.deepEqual(models.find(({ id }) => id === "openai/gpt-4o-mini"), {
    id: "openai/gpt-4o-mini",
    contextWindow: 120_000,
  });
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

test("rescue generates and retains the model's concrete action, including when a different method is requested", async (t) => {
  const path = "/api/quit/coach/episodes";
  const requests = [];
  const firstReply = {
    title: "把烟盒收起来",
    text: "把烟盒放进抽屉，再拿起水杯慢慢喝三口。饭后这会儿难熬，你可以先做这一件事。",
  };
  const nextReply = {
    title: "走到门边数脚步",
    text: "从座位走到门口，边走边慢慢数十步，再走回来。我们先一起过完这一小段。",
  };
  const thirdReply = {
    title: "整理一下钥匙",
    text: "把钥匙从口袋里拿出来，按大小重新排一次。就让双手先忙这一小会儿。",
  };
  // The first replacement repeats a previous action. The next completion supplies a different one.
  const outputs = [firstReply, firstReply, nextReply, thirdReply];
  const f = await fixture(t, {
    outboundService: async (request) => {
      requests.push({ url: request.url, body: await request.json() });
      const reply = outputs[requests.length - 1];
      return Response.json({
        choices: [{ message: { content: JSON.stringify(reply) } }],
      });
    },
  });
  await f.setup();
  await json(f, "PUT", providersPath, deepseek);
  const binding = {
    enabled: true,
    providerId: deepseek.id,
    model: "test-rescue",
  };
  await json(f, "PUT", settingsPath, binding);

  for (const [message, kind] of [
    ["现在胸口疼", "urgent"],
    ["戒烟药该吃多少？", "medication"],
  ]) {
    const card = await json(f, "POST", path, { message });
    assert.equal(card.kind, kind);
    assert.equal(card.comfort, undefined);
  }
  assert.equal(requests.length, 0);

  const details = { triggerKey: "饭后", message: "同事都出去抽烟了" };
  const first = await json(f, "POST", path, details, 201);
  function checkAction(card, generated) {
    assert.equal(card.kind, "action");
    assert.deepEqual(card.comfort, { source: "ai", text: generated.text });
    assert.equal(card.title, generated.title);
    assert.equal(card.episode.strategyTitle, generated.title);
    assert.equal(card.message, generated.text);
    assert.equal(card.episode.strategyAction, generated.text);
    assert.deepEqual(card.actionSteps, [generated.text]);
  }
  checkAction(first, firstReply);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, deepseek.baseUrl + "/v1/chat/completions");
  assert.equal(requests[0].body.model, binding.model);
  for (const value of Object.values(details)) {
    assert.ok(requests[0].body.messages[1].content.includes(value));
  }
  const reused = await json(f, "POST", path, {});
  checkAction(reused, firstReply);
  assert.equal(reused.episode.episodeId, first.episode.episodeId);
  assert.equal(requests.length, 1);

  const replace = {
    replaceEpisodeId: first.episode.episodeId,
    currentStrategyKey: first.episode.strategyKey,
  };
  const changed = await json(f, "POST", path, replace);
  checkAction(changed, nextReply);
  assert.equal(changed.episode.episodeId, first.episode.episodeId);
  assert.equal(changed.episode.followupDueAt, first.episode.followupDueAt);
  assert.equal(requests.length, 3);
  assert.ok(requests[1].body.messages[1].content.includes(firstReply.text));
  const retry = await json(f, "POST", path, replace);
  checkAction(retry, nextReply);
  assert.equal(requests.length, 3);

  const third = await json(f, "POST", path, {
    replaceEpisodeId: changed.episode.episodeId,
    currentStrategyKey: changed.episode.strategyKey,
  });
  checkAction(third, thirdReply);
  assert.equal(requests.length, 4);
  const context = requests[3].body.messages[1].content;
  assert.ok(context.includes(firstReply.text));
  assert.ok(context.includes(nextReply.text));

  await f.now(third.episode.followupDueAt);
  const state = await json(f, "GET", "/api/quit/coach");
  assert.deepEqual(state.pendingFollowups, [third.episode]);
  const followedUp = await json(
    f,
    "PATCH",
    path + "/" + changed.episode.episodeId,
    {
      generation: changed.generation,
      cravingEased: true,
      strategyFeedback: "helped",
    },
  );
  assert.equal(followedUp.recentEpisodes[0].strategyAction, thirdReply.text);
  assert.equal(followedUp.followupStats.answeredCount, 1);
  assert.equal(requests.length, 4);
});

test("unavailable or invalid rescue generation returns an error and leaves the episode unchanged", async (t) => {
  const path = "/api/quit/coach/episodes";
  let calls = 0;
  let upstream = () =>
    new Response("Provider unreachable: 请帮我缓解私人烦恼", { status: 503 });
  const errors = [];
  const f = await fixture(t, {
    handleStructuredLogs({ level, message }) {
      if (level === "error") errors.push(message);
    },
    outboundService: () => {
      calls++;
      return upstream();
    },
  });
  await f.setup();
  const readEpisodes = async () =>
    (await json(f, "GET", "/api/quit/coach")).recentEpisodes;
  const unconfigured = await json(f, "POST", path, {}, 400);
  assert.equal(unconfigured.code, "ai_not_configured");
  assert.deepEqual(await readEpisodes(), []);
  assert.equal(calls, 0);
  await json(f, "PUT", providersPath, deepseek);
  await json(f, "PUT", settingsPath, {
    enabled: true,
    providerId: deepseek.id,
    model: "test-rescue",
  });

  const unavailable = await json(
    f,
    "POST",
    path,
    { message: "请帮我缓解私人烦恼" },
    502,
  );
  assert.equal(unavailable.comfort, undefined);
  assert.deepEqual(await readEpisodes(), []);

  const generated = {
    title: "换个位置",
    text: "走到门边，把口袋里的烟放进柜子，再坐到另一张椅子上。先给自己留一点空间。",
  };
  const completion = (content) =>
    Response.json({ choices: [{ message: { content } }] });
  upstream = () => completion(JSON.stringify(generated));
  const current = await json(f, "POST", path, { triggerKey: "工作间隙" }, 201);
  const replace = {
    replaceEpisodeId: current.episode.episodeId,
    currentStrategyKey: current.episode.strategyKey,
    triggerKey: "另一个场景",
  };
  for (const invalid of [
    "只有安慰，没有结构化动作。",
    JSON.stringify({ title: "换个位置", text: "" }),
  ]) {
    upstream = () => completion(invalid);
    const failed = await json(f, "POST", path, replace, 502);
    assert.equal(failed.comfort, undefined);
    assert.deepEqual(await readEpisodes(), [current.episode]);
  }
  upstream = () => completion(JSON.stringify(generated));
  const repeated = await json(f, "POST", path, replace, 502);
  assert.equal(repeated.code, "ai_invalid");
  assert.equal(errors.length, 4);
  assert.match(errors[0], /upstreamStatus\W+503/);
  assert.match(errors[0], /Provider unreachable: \[REDACTED\]/);
  assert.doesNotMatch(errors[0], /私人烦恼/);
  assert.match(errors[1], /reason\W+invalid_json/);
  assert.match(errors[1], /causeType\W+SyntaxError/);
  assert.match(errors[2], /reason\W+invalid_suggestion/);
  assert.match(errors[3], /reason\W+duplicate_suggestion/);
  assert.doesNotMatch(errors.join(" "), /换个位置|只有安慰|另一个场景|sk-secret/);
  assert.deepEqual(await readEpisodes(), [current.episode]);
  await f.now(current.episode.followupDueAt);
  await json(f, "DELETE", providersPath + "/" + deepseek.id);
  await json(f, "POST", path, {}, 400);
  const state = await json(f, "GET", "/api/quit/coach");
  assert.deepEqual(state.pendingFollowups, [current.episode]);
  assert.deepEqual(state.recentEpisodes, [current.episode]);
  assert.equal(calls, 6);
});

test("quit advice binds configured providers and models, reports errors and keeps favorites", async (t) => {
  const requests = [];
  let upstreamStatus = 200;
  const reply = "先停下来， 喝杯水再决定。";
  const errors = [];
  const f = await fixture(t, {
    handleStructuredLogs({ level, message }) {
      if (level === "error") errors.push(message);
    },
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
  assert.equal((await json(f, "POST", advicePath, {}, 400)).code, "ai_not_configured");
  assert.equal(requests.length, 0);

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
  assert.deepEqual(await json(f, "POST", advicePath, {}, 400), {
    code: "ai_failed",
    error: "模型接口返回错误（HTTP 500）",
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /event\W+quit\.advice_failed/);
  assert.match(errors[0], /upstreamStatus\W+500\b/);
  assert.match(errors[0], /upstream error/);
  assert.doesNotMatch(errors[0], /先停下来/);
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
  assert.equal((await json(f, "POST", advicePath, {}, 400)).code, "ai_not_configured");
  await json(f, "DELETE", `${providersPath}/${anthropic.id}`);
  assert.equal((await json(f, "POST", advicePath, {}, 400)).code, "ai_not_configured");
  assert.equal((await json(f, "GET", "/api/quit")).aiEnabled, false);
  assert.equal(requests.length, count);
});

test("戒烟劝告和救急仅在开启后跟随默认模型，单独指定时不改用其他供应商", async (t) => {
  const requests = [];
  const advice = "先给自己一点时间。";
  let content = advice;
  const f = await fixture(t, {
    outboundService: async (request) => {
      const { model } = await request.json();
      requests.push([new URL(request.url).host, model]);
      return Response.json({ choices: [{ message: { content } }] });
    },
  });
  await f.setup();
  const first = { providerId: deepseek.id, model: deepseek.defaultModel };
  const second = { providerId: "other", model: "other-model" };
  const follow = { providerId: "", model: "" };
  const enabled = { enabled: true, ...follow };
  const rescue = "/api/quit/coach/episodes";
  const preview = settingsPath + "/test";
  const setDefault = (binding) =>
    json(f, "PUT", "/api/assistant/settings", binding);

  await json(f, "PUT", providersPath, deepseek);
  await json(f, "PUT", providersPath, {
    ...deepseek,
    id: second.providerId,
    baseUrl: "https://other.example.com",
    defaultModel: second.model,
  });
  await json(f, "PUT", settingsPath, enabled, 400);
  await json(f, "POST", preview, follow, 400);
  await setDefault(first);
  await json(f, "PUT", settingsPath, { ...enabled, model: "missing-provider" }, 400);
  await json(f, "PUT", settingsPath, { ...enabled, ...first, model: "tts-1" }, 400);
  assert.equal((await json(f, "GET", "/api/quit")).aiEnabled, false);
  for (const path of [advicePath, rescue]) {
    const disabled = await json(f, "POST", path, {}, 400);
    assert.equal(disabled.code, "ai_not_configured");
    assert.match(disabled.error, /扩展与自动化 → 扩展.*AI 戒烟劝告/);
  }
  assert.deepEqual(requests, []);

  await json(f, "PUT", settingsPath, enabled);
  assert.deepEqual(await json(f, "GET", settingsPath), enabled);
  assert.equal((await json(f, "GET", "/api/quit")).aiEnabled, true);
  assert.equal((await json(f, "POST", preview, follow)).advice.model, first.model);
  await setDefault(second);
  assert.equal((await json(f, "POST", advicePath, {})).model, second.model);
  content = JSON.stringify({ title: "换个位置", text: "去窗边站一会儿。" });
  await json(f, "POST", rescue, {}, 201);
  content = advice;
  assert.deepEqual(requests, [
    ["api.deepseek.com", first.model],
    ["other.example.com", second.model],
    ["other.example.com", second.model],
  ]);

  await setDefault(follow);
  assert.equal((await json(f, "GET", "/api/quit")).aiEnabled, false);
  await json(f, "POST", advicePath, {}, 400);
  await json(f, "POST", preview, follow, 400);
  assert.equal(requests.length, 3);

  const override = { enabled: true, ...first };
  await json(f, "PUT", settingsPath, override);
  await setDefault(second);
  assert.equal((await json(f, "POST", preview, follow)).advice.model, second.model);
  assert.deepEqual(await json(f, "GET", settingsPath), override);
  assert.equal((await json(f, "POST", advicePath, {})).model, first.model);
  await json(f, "DELETE", providersPath + "/" + first.providerId);
  await json(f, "POST", advicePath, {}, 400);
  await json(f, "POST", preview, {}, 400);
  await json(f, "PUT", settingsPath, { ...override, enabled: false });
  assert.equal((await json(f, "GET", "/api/quit")).aiEnabled, false);
  assert.equal(requests.length, 5);
});
