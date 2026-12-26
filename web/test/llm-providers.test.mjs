import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LLM_PROVIDERS, providerIcon } from "../src/llmProviders.ts";

test("文本与语音预设都有本地图标，同一主机的自定义路径沿用品牌图标", () => {
  const icons = readFileSync(
    new URL("../src/provider-icons.svg", import.meta.url),
    "utf8",
  );
  for (const { id, baseUrl } of LLM_PROVIDERS) {
    assert.deepEqual(providerIcon(baseUrl), { symbol: id });
    assert.ok(icons.includes(`<symbol id="${id}"`), id);
  }
  assert.deepEqual(providerIcon("https://API.OpenAI.com/other/v1"), {
    symbol: "openai",
  });
});

test("自定义图标只请求站点根目录，忽略凭据和接口参数", () => {
  assert.deepEqual(
    providerIcon(
      "https://user:pass@api.openai.com.example.org:9443/api/v1?key=test#model",
    ),
    { favicon: "https://api.openai.com.example.org:9443/favicon.ico" },
  );
  assert.equal(providerIcon(""), undefined);
  assert.equal(providerIcon("data:text/plain,example"), undefined);
});

test("OpenCode 使用兼容 Chat Completions 的接口和预设模型", () => {
  const preset = LLM_PROVIDERS.find(({ id }) => id === "opencode");
  assert.equal(preset.protocol, "openai");
  assert.equal(preset.baseUrl, "https://opencode.ai/inference/openai/v1");
  assert.ok(preset.defaultModel && preset.models.includes(preset.defaultModel));
});
