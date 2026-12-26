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

test("语音合成保留 HTTP 和业务拒绝原文，屏蔽密钥、朗读内容和音色", async (t) => {
  const replies = [
    new Response("Too many requests: private-key for private-project", {
      status: 429,
    }),
    Response.json({
      base_resp: {
        status_code: 1001,
        status_msg: "Rejected private-text for private-voice",
      },
    }),
    Response.json({ base_resp: { status_code: 0 } }),
    new Response("Malformed reply"),
  ];
  const failures = [];
  const f = await fixture(t, {
    outboundService: () => replies.shift(),
    handleStructuredLogs({ level, message }) {
      if (level === "error") failures.push(message);
    },
  });
  await f.setup();
  const provider = await f.send("PUT", providerPath, {
    id: "minimax",
    name: "minimax",
    baseUrl: "https://api.minimaxi.com/v1",
    defaultModel: "MiniMax-M2.7",
    apiKey: "private-key",
    extraBody: { metadata: { tags: ["private-project"] } },
  });
  assert.equal(provider.status, 200);
  for (const reason of [
    "http_error",
    "rejected",
    "empty_audio",
    "invalid_json",
  ]) {
    const res = await f.send("POST", speechPath, {
      text: "private-text",
      preview: {
        providerId: "minimax",
        model: "speech-2.8-turbo",
        voice: "private-voice",
      },
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).code, "invalid");
    assert.match(failures.at(-1), new RegExp("reason\\W+" + reason));
  }
  assert.equal(failures.length, 4);
  assert.match(failures[3], /upstreamStatus\W+200/);
  assert.match(failures[3], /causeType\W+SyntaxError/);
  assert.match(failures[0], /upstreamStatus\W+429/);
  assert.match(failures[1], /upstreamStatus\W+200/);
  assert.match(failures[1], /upstreamCode\W+1001/);
  assert.match(failures[0], /Too many requests: \[REDACTED\] for \[REDACTED\]/);
  assert.match(failures[1], /Rejected \[REDACTED\] for \[REDACTED\]/);
  assert.match(failures[3], /Malformed reply/);
  assert.doesNotMatch(failures.join(" "), /private-/);
});

test("豆包流式和普通错误保留失败帧，省略已收到的音频", async (t) => {
  const replies = [
    '{"event":"audio","audio":"SUQ="}\n{"event":"error","message":"Audio rejected"}',
    '{"event":"final","reason":"TTS_SESSION_ABORTED"}',
    '{"code":"quota","message":"Voice quota exceeded"}',
  ];
  const failures = [];
  const f = await fixture(t, {
    outboundService: () =>
      new Response(replies.shift(), {
        headers: { "X-Tt-Logid": "voice-stream" },
      }),
    handleStructuredLogs({ level, message }) {
      if (level === "error") failures.push(message);
    },
  });
  await f.setup();
  const provider = await f.send("PUT", providerPath, {
    id: "doubao-voice",
    name: "doubao-voice",
    baseUrl: "https://voice.cn-beijing.volces.com",
    defaultModel: "",
    apiKey: "private-key",
  });
  assert.equal(provider.status, 200);
  for (const expected of [
    /Audio rejected/,
    /TTS_SESSION_ABORTED/,
    /Voice quota exceeded/,
  ]) {
    const res = await f.send("POST", speechPath, {
      text: "private-text",
      preview: {
        providerId: "doubao-voice",
        model: "doubao-seed-tts-3.0",
        voice: "multi_female_tuanzi_v3_uranus_bigtts",
      },
    });
    assert.equal(res.status, 502);
    assert.doesNotMatch(await res.text(), expected);
    assert.match(failures.at(-1), expected);
    assert.match(failures.at(-1), /upstreamRequestId\W+voice-stream/);
    assert.doesNotMatch(failures.at(-1), /SUQ=|private-/);
  }
  assert.equal(failures.length, 3);
});

test("native voice previews decode Doubao, MiniMax and Qwen responses without changing the saved voice", async (t) => {
  const audio = Uint8Array.of(73, 68, 51, 32);
  const calls = [];
  const headers = [];
  const signedUrl =
    "http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/voice.wav?Signature=fixture";
  const f = await fixture(t, {
    outboundService: async (request) => {
      const url = new URL(request.url);
      headers.push(request.headers);
      calls.push({
        url: request.url,
        method: request.method,
        authorization: request.headers.get("Authorization"),
        key: request.headers.get("X-Api-Key"),
        body: request.method === "POST" ? await request.json() : null,
      });
      if (url.hostname.endsWith(".volces.com")) {
        return new Response(
          [
            { event: "ready" },
            { event: "audio", audio: "SUQ=" },
            { event: "audio", audio: "MyA=" },
            { event: "final", reason: "TTS_STREAM_FINAL_REASON_CLOSED" },
          ]
            .map(JSON.stringify)
            .join("\n"),
        );
      }
      if (url.hostname === "api.minimaxi.com") {
        return Response.json({
          base_resp: { status_code: 0 },
          data: { audio: "49443320" },
        });
      }
      if (url.hostname === "dashscope.aliyuncs.com") {
        const unsafe = calls.at(-1).body.input.voice === "unexpected";
        return Response.json({
          output: {
            audio: { url: unsafe ? "https://other.test/file" : signedUrl },
          },
        });
      }
      return new Response(audio, {
        headers: { "Content-Type": "application/octet-stream" },
      });
    },
  });
  await f.setup();
  const providers = [
    [
      "doubao-voice",
      "https://voice.cn-beijing.volces.com",
      "",
      "doubao-seed-tts-3.0",
      "multi_female_tuanzi_v3_uranus_bigtts",
      "audio/mpeg",
    ],
    [
      "minimax",
      "https://api.minimaxi.com/v1",
      "MiniMax-M2.7",
      "speech-2.8-turbo",
      "Chinese (Mandarin)_Warm_Bestie",
      "audio/mpeg",
    ],
    [
      "qwen",
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
      "qwen-plus",
      "qwen3-tts-flash",
      "Cherry",
      "audio/wav",
    ],
  ];
  for (const [
    providerId,
    baseUrl,
    defaultModel,
    model,
    voice,
    type,
  ] of providers) {
    const response = await f.send("PUT", providerPath, {
      id: providerId,
      name: providerId,
      baseUrl,
      defaultModel,
      apiKey: `${providerId}-key`,
      extraBody: { metadata: { source: providerId } },
      headers: [
        { name: "User-Agent", value: "SpeechClient/1" },
        { name: "X-Project-ID", value: providerId },
      ],
    });
    assert.equal(response.status, 200);
    const preview = { providerId, model, voice };
    const sample = await f.send("POST", speechPath, { text: "你好", preview });
    assert.equal(
      sample.status,
      200,
      sample.ok ? undefined : await sample.text(),
    );
    assert.equal(sample.headers.get("content-type"), type);
    assert.deepEqual(new Uint8Array(await sample.arrayBuffer()), audio);
    assert.equal(await (await f.send("GET", settingsPath)).json(), null);
    assert.equal(
      (
        await f.send("PUT", "/api/assistant/settings", {
          providerId,
          model,
          persona: "general",
        })
      ).status,
      400,
    );
  }
  const [doubao, minimax, qwen, download] = calls;
  for (const [i, [providerId]] of providers.entries()) {
    assert.equal(headers[i].get("user-agent"), "SpeechClient/1");
    assert.equal(headers[i].get("x-project-id"), providerId);
  }
  assert.notEqual(headers[3].get("user-agent"), "SpeechClient/1");
  assert.equal(headers[3].get("x-project-id"), null);
  assert.deepEqual(doubao, {
    url: "https://voice.cn-beijing.volces.com/api/v3/text-to-speech/multi_female_tuanzi_v3_uranus_bigtts/streaming",
    method: "POST",
    authorization: null,
    key: "doubao-voice-key",
    body: {
      model_id: "doubao-seed-tts-3.0",
      metadata: { source: "doubao-voice" },
      text: "你好",
      output_format: { format: "mp3", sample_rate: 24000 },
      enable_markdown_filter: true,
    },
  });
  assert.equal(minimax.url, "https://api.minimaxi.com/v1/t2a_v2");
  assert.equal(minimax.authorization, "Bearer minimax-key");
  assert.equal(
    minimax.body.voice_setting.voice_id,
    "Chinese (Mandarin)_Warm_Bestie",
  );
  assert.equal(minimax.body.output_format, "hex");
  assert.deepEqual(minimax.body.metadata, { source: "minimax" });
  assert.equal(
    qwen.url,
    "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
  );
  assert.equal(qwen.authorization, "Bearer qwen-key");
  assert.deepEqual(qwen.body, {
    metadata: { source: "qwen" },
    model: "qwen3-tts-flash",
    input: { text: "你好", voice: "Cherry" },
  });
  assert.deepEqual(download, {
    url: signedUrl.replace("http:", "https:"),
    method: "GET",
    authorization: null,
    key: null,
    body: null,
  });

  const selected = {
    providerId: "qwen",
    model: "qwen3-tts-flash",
    voice: "Serena",
  };
  assert.deepEqual(
    await (await f.send("PUT", settingsPath, selected)).json(),
    selected,
  );
  assert.equal(
    (await f.send("POST", speechPath, { text: "好".repeat(601) })).status,
    400,
  );
  assert.equal(
    (await f.send("POST", speechPath, { text: "再见" })).status,
    200,
  );
  assert.equal(calls.at(-2).body.input.voice, "Serena");
  const invalid = await f.send("POST", speechPath, {
    text: "再见",
    preview: { ...selected, voice: "unexpected" },
  });
  assert.equal(invalid.status, 502);
  assert.equal(calls.at(-1).url, qwen.url);
  assert.deepEqual(await (await f.send("GET", settingsPath)).json(), selected);
});

test("speech uses its own saved binding and the current provider credentials; preview does not replace it", async (t) => {
  const calls = [];
  const bytes = new Uint8Array([73, 68, 51, 0]);
  const f = await fixture(t, {
    outboundService: async (req) => {
      calls.push({
        url: req.url,
        key: req.headers.get("Authorization"),
        agent: req.headers.get("User-Agent"),
        project: req.headers.get("X-Project-ID"),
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
    extraBody: { speed: 1.2, prompt_cache_key: "${sessionId}" },
    headers: [
      { name: "user-agent", value: "SpeechClient/2" },
      { name: "X-Project-ID", value: "voice-preview" },
    ],
  };
  assert.equal((await f.send("PUT", providerPath, provider)).status, 200);
  const sample = { ...binding, voice: "preview-only" };
  const preview = await f.send("POST", speechPath, {
    text: "试听",
    preview: sample,
  });
  assert.equal(preview.status, 200, await preview.text());
  assert.equal(calls[0].agent, "SpeechClient/2");
  assert.equal(calls[0].project, "voice-preview");
  assert.equal(calls[0].body.speed, 1.2);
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
    (
      await f.send("PUT", providerPath, {
        ...provider,
        apiKey: "fixture-two",
        headers: [{ name: "User-Agent", value: "SpeechClient/3" }],
      })
    ).status,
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
    agent: "SpeechClient/3",
    project: null,
    body: {
      input: "自动朗读",
      speed: 1.2,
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
