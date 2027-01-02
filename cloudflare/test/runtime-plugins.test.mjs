import assert from "node:assert/strict";
import { test } from "vitest";
import { fixture } from "./fixture.mjs";
import { completion, disableChatTitles } from "./chat-fixture.mjs";

const path = "/api/chat/runtime-plugins";
const optional = [
  "session-checkpoint-policy",
  "SkillRegistry",
  "SessionTitleService",
];

async function json(f, method, body, expected = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, expected, await response.clone().text());
  return response.json();
}

test("运行时插件接口返回说明和固定开关，可选插件可开关并保存", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("GET", path)).status, 401);
  await f.setup();

  const body = await json(f, "GET");
  assert.equal(body.cordis, "4.3.0");
  assert.equal(body.plugins.length, 26);
  const names = body.plugins.map((plugin) => plugin.name);
  for (const name of [
    "AgentLoop",
    "llm-retry",
    "llm-pi-ai",
    "SessionController",
    "TypertGatewayService",
    "WorkerSessionQuery",
  ])
    assert.ok(names.includes(name), name);
  for (const plugin of body.plugins) {
    assert.match(plugin.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    assert.match(plugin.package, /^@deepseek-ai\/dsh-/);
    assert.ok(plugin.description.length > 4, plugin.name);
    assert.equal(typeof plugin.fixed, "boolean");
    assert.equal(typeof plugin.enabled, "boolean");
    assert.equal(plugin.enabled, true);
  }
  assert.deepEqual(
    body.plugins
      .filter((plugin) => !plugin.fixed)
      .map((plugin) => plugin.name)
      .sort(),
    [...optional].sort(),
  );
  const loop = body.plugins.find((plugin) => plugin.name === "AgentLoop");
  assert.equal(loop.fixed, true);
  assert.match(loop.description, /Agent 循环/);
  const retry = body.plugins.find((plugin) => plugin.name === "llm-retry");
  assert.equal(retry.fixed, true);
  assert.equal(retry.package, "@deepseek-ai/dsh-llm-retry");
  assert.match(retry.description, /重试/);

  // 固定插件不能关闭，参数或插件名无效时拒绝请求。
  const fixed = await f.send("PATCH", path, {
    name: "AgentLoop",
    enabled: false,
  });
  assert.equal(fixed.status, 400);
  assert.equal((await fixed.json()).code, "fixed_plugin");
  for (const payload of [
    {},
    { name: "AgentLoop" },
    { name: "missing-plugin", enabled: false },
    { name: "AgentLoop", enabled: "off" },
  ]) {
    const response = await f.send("PATCH", path, payload);
    assert.equal(response.status, 400, JSON.stringify(payload));
    assert.equal((await response.json()).code, "invalid");
  }

  // 可选插件关闭后仍留在列表里，刷新后状态保持一致。
  for (const name of optional) {
    const off = await json(f, "PATCH", { name, enabled: false });
    assert.equal(off.plugins.length, 26);
    assert.equal(
      off.plugins.find((plugin) => plugin.name === name).enabled,
      false,
    );
    const after = await json(f, "GET");
    assert.equal(
      after.plugins.find((plugin) => plugin.name === name).enabled,
      false,
    );
    const on = await json(f, "PATCH", { name, enabled: true });
    assert.equal(
      on.plugins.find((plugin) => plugin.name === name).enabled,
      true,
    );
  }
  const stored = await f.db
    .prepare("SELECT value FROM settings WHERE key = 'runtime_plugin_modes'")
    .first("value");
  assert.deepEqual(JSON.parse(stored), {
    "session-checkpoint-policy": "on",
    SkillRegistry: "on",
    SessionTitleService: "on",
  });

  // 只读之外的修改入口只有 PATCH。
  assert.equal((await f.send("POST", path, {})).status, 404);
  assert.equal((await f.send("DELETE", path)).status, 404);
});

test("宿主启动时按已保存的开关跳过可选插件，聊天仍可完成", async (t) => {
  const f = await fixture(t, {
    outboundService: async (request) =>
      completion("收到", await request.json()),
  });
  await f.setup();
  await disableChatTitles(f);
  const provider = await f.send("PUT", "/api/settings/llm-providers", {
    id: "fixture",
    name: "测试",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: "fixture-model",
  });
  assert.equal(provider.status, 200, await provider.clone().text());
  await f.db
    .prepare(
      "INSERT INTO settings(key, value, updated_at) VALUES ('runtime_plugin_modes', ?, ?)",
    )
    .bind(
      JSON.stringify({
        "session-checkpoint-policy": "off",
        SkillRegistry: "off",
        SessionTitleService: "off",
      }),
      "2026-10-13T01:00:00.000Z",
    )
    .run();

  const body = await json(f, "GET");
  assert.equal(body.plugins.length, 26);
  for (const name of optional)
    assert.equal(
      body.plugins.find((plugin) => plugin.name === name).enabled,
      false,
      name,
    );
  assert.equal(body.plugins.filter((plugin) => plugin.fixed).length, 23);
  for (const plugin of body.plugins.filter((entry) => entry.fixed))
    assert.equal(plugin.enabled, true, plugin.name);

  const input = {
    requestId: "a".repeat(32),
    space: "chat",
    providerId: "fixture",
    model: "fixture-model",
    content: "你好",
    includeContext: false,
  };
  const created = await f.send("POST", "/api/chat/runs", input);
  assert.equal(created.status, 200, await created.clone().text());
  let job;
  for (let attempt = 0; attempt < 250; attempt++) {
    const response = await f.send("GET", "/api/chat/runs/" + input.requestId);
    if (response.status === 200) {
      job = await response.json();
      if (!job.settling && job.state !== "running") break;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(job?.state, "complete");
  const history = await f.send("GET", "/api/chat/sessions/" + job.session.id);
  assert.equal(history.status, 200, await history.clone().text());
  const detail = await history.json();
  assert.equal(detail.messages.at(-1).content, "收到");
});
