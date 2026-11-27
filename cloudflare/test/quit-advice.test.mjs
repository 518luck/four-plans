import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";

test("quit advice settings, AI generation with context, fallback and favorites", async (t) => {
  const aiRequests = [];
  let aiStatus = 200;
  let aiReply = "坚持无烟第 2 天，你省下的烟钱足够买一顿好饭，深呼吸撑过这 10 分钟。";

  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    outboundService: async (request) => {
      aiRequests.push({
        url: request.url,
        auth: request.headers.get("Authorization"),
        body: await request.json(),
      });
      if (aiStatus !== 200) {
        return new Response("upstream error", { status: aiStatus });
      }
      return Response.json({
        choices: [{ message: { content: aiReply } }],
      });
    },
  });

  assert.equal((await f.send("GET", "/api/settings/advice")).status, 401);
  assert.equal((await f.send("POST", "/api/quit/advice", {})).status, 401);

  await f.setup();

  // Initial settings are disabled with no key.
  let r = await f.send("GET", "/api/settings/advice");
  assert.equal(r.status, 200);
  let settings = await r.json();
  assert.equal(settings.enabled, false);
  assert.equal(settings.hasApiKey, false);

  // Builtin fallback works when AI is disabled and respects excludeText.
  r = await f.send("POST", "/api/quit/advice", {});
  assert.equal(r.status, 200);
  const builtin1 = await r.json();
  assert.equal(builtin1.source, "builtin");
  assert.ok(builtin1.text.length > 0);

  r = await f.send("POST", "/api/quit/advice", { excludeText: builtin1.text });
  assert.equal(r.status, 200);
  const builtin2 = await r.json();
  assert.equal(builtin2.source, "builtin");
  assert.notEqual(builtin2.text, builtin1.text);

  // Validation rejects enabled without key/url/model.
  r = await f.send("PUT", "/api/settings/advice", {
    enabled: true,
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
  });
  assert.equal(r.status, 400);

  // Save AI settings and verify key is masked in responses.
  r = await f.send("PUT", "/api/settings/advice", {
    enabled: true,
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
    apiKey: "sk-secret-1234567890",
  });
  assert.equal(r.status, 200);
  settings = await r.json();
  assert.equal(settings.enabled, true);
  assert.equal(settings.hasApiKey, true);
  assert.equal(settings.apiKeyMasked, "sk-****7890");

  // Updating model without resending apiKey preserves existing key.
  r = await f.send("PUT", "/api/settings/advice", {
    enabled: true,
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-reasoner",
  });
  assert.equal(r.status, 200);
  settings = await r.json();
  assert.equal(settings.model, "deepseek-reasoner");
  assert.equal(settings.hasApiKey, true);

  // Create quit profile + craving event so prompt carries live quit stats.
  await f.send("PUT", "/api/quit/profile", {
    startedAt: "2026-10-11T01:00:00Z",
    cigarettesPerDay: 20,
    pricePerPack: 25,
    cigarettesPerPack: 20,
  });
  await f.send("POST", "/api/quit/events", {
    kind: "craving",
    triggerTag: "饭后习惯",
    notes: "",
  });

  // Test connection endpoint hits OpenAI-compatible chat/completions URL.
  r = await f.send("POST", "/api/settings/advice/test", {});
  assert.equal(r.status, 200, await r.clone().text());
  const testRes = await r.json();
  assert.equal(testRes.advice.source, "ai");
  assert.equal(testRes.advice.text, aiReply);
  assert.equal(aiRequests[0].url, "https://api.deepseek.com/v1/chat/completions");
  assert.equal(aiRequests[0].auth, "Bearer sk-secret-1234567890");
  assert.equal(aiRequests[0].body.model, "deepseek-reasoner");
  const promptText = aiRequests[0].body.messages[1].content;
  assert.match(promptText, /2 天/);
  assert.match(promptText, /饭后习惯/);

  // Generating advice calls AI with excludeText and returns AI source.
  aiReply = "别被饭后那口惯性骗了，你已经扛住 1 次烟瘾，继续保持。";
  r = await f.send("POST", "/api/quit/advice", {
    excludeText: "旧的劝告",
  });
  assert.equal(r.status, 200);
  const aiAdvice = await r.json();
  assert.equal(aiAdvice.source, "ai");
  assert.equal(aiAdvice.text, aiReply);
  assert.match(aiRequests[1].body.messages[1].content, /旧的劝告/);

  // Upstream AI failure gracefully falls back to builtin advice.
  aiStatus = 500;
  r = await f.send("POST", "/api/quit/advice", {});
  assert.equal(r.status, 200);
  const fallback = await r.json();
  assert.equal(fallback.source, "builtin");
  assert.ok(fallback.fallbackReason);

  // Favorites add, deduplicate, reflect in GET /api/quit, and delete.
  r = await f.send("POST", "/api/quit/advice/favorites", {
    text: aiAdvice.text,
    category: aiAdvice.category,
    source: "ai",
  });
  assert.equal(r.status, 201);
  let favRes = await r.json();
  assert.equal(favRes.favorites.length, 1);

  // Duplicate favorite text is ignored cleanly.
  r = await f.send("POST", "/api/quit/advice/favorites", {
    text: aiAdvice.text,
    category: aiAdvice.category,
    source: "ai",
  });
  assert.equal(r.status, 201);
  favRes = await r.json();
  assert.equal(favRes.favorites.length, 1);

  r = await f.send("GET", "/api/quit");
  assert.equal(r.status, 200);
  const quitState = await r.json();
  assert.equal(quitState.aiEnabled, true);
  assert.equal(quitState.favorites.length, 1);

  const favId = favRes.favorites[0].id;
  r = await f.send("DELETE", `/api/quit/advice/favorites/${favId}`);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).favorites.length, 0);
  assert.equal(
    (await f.send("DELETE", `/api/quit/advice/favorites/${favId}`)).status,
    404,
  );
});
