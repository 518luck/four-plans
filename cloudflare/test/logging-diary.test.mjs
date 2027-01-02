import assert from "node:assert/strict";
import { test } from "vitest";
import { completion } from "./chat-fixture.mjs";
import { fixture, origin } from "./fixture.mjs";
import { collectLogs } from "./logging-helper.mjs";

const schedule = "/api/scheduled-tasks/mascot-diary";

test("多云日记返回 false 时按时记录 reason/date/trigger 并保留失败状态", async (t) => {
  const { entries, handleStructuredLogs } = collectLogs();
  const answers = ["太长了".repeat(60), "今天的小事。", "今天的小事。"];
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    handleStructuredLogs,
    outboundService: async (request) => {
      const body = await request.json();
      if (body.stream) return completion("助手回复", body);
      return completion(answers.shift() ?? "没有更多", body);
    },
  });
  const json = async (method, path, data) => {
    const response = await f.send(method, path, data);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const tick = async () => {
    const r = await f.mf.dispatchFetch(origin + "/cdn-cgi/local/scheduled");
    assert.equal(r.status, 200, await r.text());
  };
  await f.setup();
  await json("PUT", schedule, { enabled: true, time: "08:00" });
  entries.length = 0;
  await tick();
  assert.equal((await json("GET", schedule)).state, "failed");
  const missing = entries.filter(
    (entry) => entry.event === "diary.generation_failed",
  );
  assert.equal(missing.length, 1, JSON.stringify(entries));
  assert.equal(missing[0].reason, "missing_model");
  assert.equal(missing[0].date, "2026-10-13");
  assert.equal(missing[0].trigger, "scheduled");

  await json("PUT", "/api/settings/llm-providers", {
    id: "test",
    name: "测试模型",
    protocol: "openai",
    baseUrl: "https://chat.test/v1",
    defaultModel: "test-model",
    apiKey: "fixture",
    models: [{ id: "test-model" }],
  });
  await json("PUT", "/api/assistant/settings", {
    providerId: "test",
    model: "test-model",
    personality: "playful",
    personalityOverrides: {
      playful: {
        label: "熊猫朋友",
        pauseMinutes: [1, 3],
        smallTalkChance: 0.5,
        voice: "语气像一只小熊。",
        focus: "今天",
        reminder: "提醒",
      },
    },
  });
  entries.length = 0;
  assert.equal((await json("POST", schedule + "/run", {})).state, "failed");
  let [failure] = entries.filter(
    (entry) => entry.event === "diary.generation_failed",
  );
  assert.ok(failure, JSON.stringify(entries));
  assert.equal(failure.reason, "reply_too_long");
  assert.equal(failure.date, "2026-10-13");
  assert.equal(failure.trigger, "manual");
  assert.doesNotMatch(failure.message ?? "", /太长了/);

  entries.length = 0;
  assert.equal((await json("POST", schedule + "/run", {})).state, "ai");
  assert.equal(
    entries.filter((entry) => entry.event === "diary.generation_failed").length,
    0,
  );
  await f.now("2026-10-14T02:00:00Z");
  entries.length = 0;
  assert.equal((await json("POST", schedule + "/run", {})).state, "failed");
  [failure] = entries.filter(
    (entry) => entry.event === "diary.generation_failed",
  );
  assert.ok(failure, JSON.stringify(entries));
  assert.equal(failure.reason, "duplicate");
  assert.equal(failure.date, "2026-10-14");
  assert.equal(failure.trigger, "manual");
});
