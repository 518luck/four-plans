import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { extraBodyError } from "../../shared/llmEndpoint.mts";
import {
  LLM_PROVIDERS,
  defaultTextModel,
  getTestModelOptions,
  providerIcon,
} from "../src/llmProviders.ts";

test("供应商额外请求体允许自定义参数，提示冲突的系统字段", () => {
  assert.equal(extraBodyError({}), undefined);
  assert.equal(
    extraBodyError({
      prompt_cache_key: "${sessionId}",
      metadata: { model: "abc" },
      temperature: 0,
    }),
    undefined,
  );
  for (const invalid of [null, 1, [], "abc"])
    assert.match(extraBodyError(invalid), /JSON 对象/);
  for (const key of [
    "model",
    "tools",
    "max_tokens",
    "input",
    "voice",
    "stream",
  ])
    assert.ok(extraBodyError({ [key]: "foo" }).includes(key));
});

test("切换供应商优先选择默认文本模型，跳过语音并保留手填模型", () => {
  const voice = { id: "voice", kind: "speech" };
  const provider = { models: [voice, { id: "first" }, { id: "next" }] };
  assert.equal(defaultTextModel({ ...provider, defaultModel: "next" }), "next");
  assert.equal(
    defaultTextModel({ ...provider, defaultModel: "manual" }),
    "manual",
  );
  assert.equal(
    defaultTextModel({ ...provider, defaultModel: "voice" }),
    "first",
  );
  assert.equal(
    defaultTextModel({ models: [voice], defaultModel: "voice" }),
    "",
  );
  assert.equal(defaultTextModel(), "");
});

test("测试连通只使用可见的文本模型，清空搜索后恢复手选项", () => {
  const models = [
    { id: "voice", kind: "speech" },
    { id: "flash", label: "快速" },
    { id: "pro", label: "深度" },
  ];
  const options = (query) => getTestModelOptions(models, query, "pro");
  assert.equal(getTestModelOptions(models, "").testModel.id, "flash");
  assert.equal(options("PRO").testModel.id, "pro");
  assert.equal(options(" 快速 ").testModel.id, "flash");
  assert.equal(options("voice").testModel, undefined);
  assert.equal(options("").testModel.id, "pro");
  assert.equal(options("fl").manualId, "");
});

test("手动添加保留模型 ID 的大小写，排除已存在的模型、语音和非法 ID", () => {
  const models = [{ id: "custom", kind: "speech" }];
  const manual = getTestModelOptions(models, " Acme/Model-V2 ");
  assert.equal(manual.testModel, undefined);
  assert.equal(manual.manualId, "Acme/Model-V2");
  for (const id of ["", "custom", "gpt-4o-mini-tts", "bad id", "x".repeat(257)])
    assert.equal(getTestModelOptions(models, id).manualId, "");
});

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
