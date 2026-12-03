import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.mjs";

const speechPath = "/api/assistant/speech";
const settingsPath = speechPath + "/settings";
const providerPath = "/api/settings/llm-providers";
const binding = {
  providerId: "voice-service",
  model: "reader-model",
  voice: "reader:soft",
};

test("speech uses its own saved binding and the current provider credentials; preview does not replace it", async (t) => {
  const calls = [];
  const bytes = new Uint8Array([73, 68, 51, 0]);
  const f = await fixture(t, {
    outboundService: async (req) => {
      calls.push({
        url: req.url,
        key: req.headers.get("Authorization"),
        body: await req.json(),
      });
      return new Response(bytes, { headers: { "Content-Type": "audio/mpeg" } });
    },
  });
  assert.equal(
    (await f.send("POST", speechPath, { text: "你好" })).status,
    401,
  );
  await f.setup();
  assert.equal(await (await f.send("GET", settingsPath)).json(), null);
  assert.equal(
    (await f.send("POST", speechPath, { text: "你好" })).status,
    400,
  );
  const provider = {
    id: binding.providerId,
    name: "声音",
    protocol: "openai",
    baseUrl: "https://voice.test/gateway/chat/completions",
    defaultModel: "chat-only",
    apiKey: "fixture-one",
  };
  assert.equal((await f.send("PUT", providerPath, provider)).status, 200);
  const sample = { ...binding, voice: "preview-only" };
  const preview = await f.send("POST", speechPath, {
    text: "试听",
    preview: sample,
  });
  assert.equal(preview.status, 200, await preview.text());
  assert.equal(await (await f.send("GET", settingsPath)).json(), null);
  assert.deepEqual(
    await (await f.send("PUT", settingsPath, binding)).json(),
    binding,
  );
  assert.equal(
    (
      await f.send("PUT", "/api/assistant/settings", {
        providerId: "",
        model: "",
        persona: "general",
      })
    ).status,
    200,
  );
  assert.deepEqual(await (await f.send("GET", settingsPath)).json(), binding);
  assert.equal(
    (await f.send("PUT", providerPath, { ...provider, apiKey: "fixture-two" }))
      .status,
    200,
  );
  const r = await f.send("POST", speechPath, { text: "自动朗读" });
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), bytes);
  assert.equal(r.headers.get("content-type"), "audio/mpeg");
  assert.deepEqual(
    calls.map((c) => c.body.voice),
    [sample.voice, binding.voice],
  );
  assert.deepEqual(calls[1], {
    url: "https://voice.test/gateway/audio/speech",
    key: "Bearer fixture-two",
    body: {
      input: "自动朗读",
      model: binding.model,
      voice: binding.voice,
      response_format: "mp3",
    },
  });
  assert.equal(
    (await f.send("DELETE", providerPath + "/" + provider.id)).status,
    200,
  );
  assert.equal(
    (await f.send("POST", speechPath, { text: "你好" })).status,
    400,
  );
  assert.equal(calls.length, 2);
});

test("speech checks the binding and handles an unsupported speech endpoint or invalid audio", async (t) => {
  let status = 404;
  const f = await fixture(t, {
    outboundService: () =>
      Response.json({ error: "fixture-private" }, { status }),
  });
  await f.setup();
  const provider = {
    id: binding.providerId,
    name: "供应商",
    protocol: "anthropic",
    baseUrl: "https://voice.test/v1",
    apiKey: "fixture",
  };
  await f.send("PUT", providerPath, provider);
  assert.equal((await f.send("PUT", settingsPath, binding)).status, 400);
  await f.send("PUT", providerPath, { ...provider, protocol: "openai" });
  for (const change of [
    { voice: "" },
    { model: "" },
    { providerId: "missing" },
  ])
    assert.equal(
      (await f.send("PUT", settingsPath, { ...binding, ...change })).status,
      400,
    );
  await f.send("PUT", settingsPath, binding);
  for (const text of ["", "声".repeat(4097)])
    assert.equal((await f.send("POST", speechPath, { text })).status, 400);
  for (status of [404, 200]) {
    const r = await f.send("POST", speechPath, { text: "试听" });
    assert.equal(r.status, 502);
    assert.doesNotMatch(await r.text(), /fixture-private/);
  }
});

test("a mixed catalog preserves speech aliases, blocks them for chat and plays GLM-TTS as WAV", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (r) => {
      if (r.url.endsWith("/models"))
        return Response.json({
          data: [
            { id: "writing" },
            { id: "my-reader", type: "text-to-speech" },
            { id: "gpt-4o-mini-tts" },
            { id: "dictation", sub_type: "speech-to-text" },
          ],
        });
      calls.push({ url: r.url, body: await r.json() });
      return new Response(new Uint8Array([82, 73, 70, 70]), {
        headers: { "content-type": "application/octet-stream" },
      });
    },
  });
  await f.setup();
  const provider = {
    id: "glm",
    name: "智谱",
    baseUrl: "https://audio.test/api/paas/v4",
    protocol: "openai",
    apiKey: "fixture",
    defaultModel: "writing",
  };
  await f.send("PUT", providerPath, provider);
  const catalog = await (
    await f.send("POST", providerPath + "/models", { providerId: "glm" })
  ).json();
  assert.deepEqual(catalog.models, [
    { id: "writing" },
    { id: "my-reader", kind: "speech" },
    { id: "gpt-4o-mini-tts", kind: "speech" },
    { id: "dictation", kind: "other" },
  ]);
  const saved = await (
    await f.send("PUT", providerPath, {
      ...provider,
      apiKey: "",
      models: catalog.models,
    })
  ).json();
  assert.deepEqual(saved.provider.models, catalog.models);
  const textAttempt = await f.send("PUT", "/api/assistant/settings", {
    providerId: "glm",
    model: "my-reader",
    persona: "general",
  });
  assert.equal(textAttempt.status, 400);
  assert.equal(
    (
      await f.send("PUT", settingsPath, {
        providerId: "glm",
        model: "writing",
        voice: "tongtong",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.send("PUT", settingsPath, {
        providerId: "glm",
        model: "glm-tts",
        voice: "tongtong",
      })
    ).status,
    200,
  );
  assert.equal(
    (await f.send("POST", speechPath, { text: "语".repeat(1025) })).status,
    400,
  );
  const result = await f.send("POST", speechPath, { text: "你好" });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("content-type"), "audio/wav");
  assert.deepEqual(calls, [
    {
      url: "https://audio.test/api/paas/v4/audio/speech",
      body: {
        model: "glm-tts",
        voice: "tongtong",
        input: "你好",
        response_format: "wav",
      },
    },
  ]);
});

test("StepAudio accepts a 1000-character speech preview and rejects longer input before synthesis", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (req) => {
      calls.push(await req.json());
      return new Response("fixture", {
        headers: { "Content-Type": "audio/mpeg" },
      });
    },
  });
  await f.setup();
  await f.send("PUT", providerPath, {
    id: "stepfun",
    name: "阶跃星辰",
    protocol: "openai",
    baseUrl: "https://audio.test/v1",
    apiKey: "fixture",
  });
  const preview = {
    providerId: "stepfun",
    model: "stepaudio-3-tts",
    voice: "zixinnansheng",
  };
  const text = "好".repeat(1000);
  assert.equal(
    (await f.send("POST", speechPath, { text, preview })).status,
    200,
  );
  assert.equal(
    (await f.send("POST", speechPath, { text: text + "啊", preview })).status,
    400,
  );
  assert.deepEqual(calls, [
    {
      model: preview.model,
      voice: preview.voice,
      input: text,
      response_format: "mp3",
    },
  ]);
});
