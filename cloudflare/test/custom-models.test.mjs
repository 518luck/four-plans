import assert from "node:assert/strict";
import { test } from "vitest";
import { fixture } from "./fixture.mjs";

const path = "/api/settings/llm-providers";
const provider = {
  id: "relay",
  name: "中转",
  protocol: "openai",
  baseUrl: "https://relay.test/v1",
  defaultModel: "family-pro",
};
const custom = {
  id: "family",
  custom: true,
  label: "自定义模型",
  contextWindow: 200_000,
  maxOutputTokens: 32_000,
  maxImages: 8,
  maxImageDimension: 1024,
  compactionThreshold: 128_000,
};

async function request(f, method, url, body) {
  const response = await f.send(method, url, body);
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}

test("自定义模型和名称相近的已拉取模型分别保存，编辑并清空选项后重开保留新值", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const listed = { id: provider.defaultModel, inputTokenLimit: 64_000 };
  const models = [listed, custom];
  const { provider: saved } = await request(f, "PUT", path, {
    ...provider,
    models: [
      listed,
      { ...custom, catalogContextWindow: 10, inputTokenLimit: 5 },
    ],
  });
  assert.deepEqual(saved.models, models);
  assert.equal(saved.defaultModel, listed.id);
  assert.deepEqual((await request(f, "GET", path)).providers[0].models, models);

  const edited = { id: custom.id, custom: true, maxImages: 2 };
  await request(f, "PUT", path, { ...provider, models: [listed, edited] });
  const stored = await f.db
    .prepare("SELECT value FROM settings WHERE key = 'llm_providers'")
    .first("value");
  assert.deepEqual(JSON.parse(stored)[0].models, [listed, edited]);
  assert.deepEqual((await request(f, "GET", path)).providers[0].models, [
    listed,
    edited,
  ]);
});

test("无效自定义参数或重复 ID 返回 400，不覆盖已保存模型", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const listed = { id: provider.defaultModel };
  await request(f, "PUT", path, { ...provider, models: [listed] });
  for (const changes of [
    { id: "" },
    { id: "a b" },
    { id: 123 },
    { id: "tts-1" },
    { label: 123 },
    { contextWindow: "200k" },
    { maxOutputTokens: custom.contextWindow + 1 },
    { maxImages: -1 },
    { maxImages: 1.5 },
    { maxImageDimension: 640 },
    { compactionThreshold: custom.contextWindow },
    { compactionThreshold: 0 },
    { custom: false },
  ]) {
    const response = await f.send("PUT", path, {
      ...provider,
      models: [{ ...custom, ...changes }],
    });
    assert.equal(response.status, 400, JSON.stringify(changes));
  }
  const duplicate = { ...custom, id: listed.id };
  for (const models of [
    [listed, duplicate],
    [duplicate, listed],
    [custom, custom],
  ]) {
    const response = await f.send("PUT", path, { ...provider, models });
    assert.equal(response.status, 400);
  }
  assert.deepEqual((await request(f, "GET", path)).providers[0].models, [
    listed,
  ]);
});

test("供应商模型列表只读取标准信息，不能设置自定义标记和图片、压缩限制", async (t) => {
  const f = await fixture(t, {
    outboundService: async () => Response.json({ data: [custom, custom] }),
  });
  await f.setup();
  const { models } = await request(f, "POST", path + "/models", {
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    apiKey: "fixture-key",
  });
  const { id, label, contextWindow, maxOutputTokens } = custom;
  assert.deepEqual(models, [{ id, label, contextWindow, maxOutputTokens }]);
});
