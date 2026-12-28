// @vitest-environment node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { customModelError } from "../../shared/customModel.mts";
import { extraBodyError } from "../../shared/llmEndpoint.mts";
import {
  LLM_PROVIDERS,
  automaticHeaders,
  defaultTextModel,
  getTestModelOptions,
  mergeProviderModels,
  parseModelTokens,
  modelTokensText,
  providerBilling,
  providerHeaderDraft,
  providerIcon,
} from "../src/llmProviders.ts";

test("自动请求头按实际接口、协议和模型类型展示，Go 会话和 API Key 只显示来源", () => {
  const go = {
    id: "custom",
    protocol: "openai",
    baseUrl: "https://opencode.ai/inference/go/openai/v1",
  };
  const names = (provider, kind = "text") =>
    automaticHeaders(provider, kind).map(({ name }) => name);
  const common = ["Authorization", "Content-Type"];
  assert.deepEqual(names(go), ["User-Agent", "x-opencode-session", ...common]);
  assert.deepEqual(names(go, "speech"), common);
  for (const baseUrl of [
    "https://opencode.ai/inference/openai/v1",
    "https://opencode.ai/inference/gopher",
    "https://opencode.ai.example.org/inference/go/openai/v1",
    "https://",
  ]) {
    assert.deepEqual(names({ ...go, baseUrl }), common);
  }
  const fields = automaticHeaders(go, "text");
  assert.match(fields.find((h) => h.name === "Authorization").value, /API Key/);
  assert.match(
    fields.find((h) => h.name === "x-opencode-session").value,
    /会话/,
  );
  const preset = (id) => LLM_PROVIDERS.find((provider) => provider.id === id);
  assert.deepEqual(names(preset("anthropic")), [
    "x-api-key",
    "anthropic-version",
    "Content-Type",
  ]);
  assert.deepEqual(names(preset("doubao-voice"), "speech"), [
    "X-Api-Key",
    "Content-Type",
  ]);
  for (const id of ["openai", "minimax", "qwen"])
    assert.deepEqual(names(preset(id), "speech"), common);
});

test("自动请求头只从已保存的同名覆盖恢复，保留其他自定义头", () => {
  const saved = {
    id: "opencode",
    protocol: "openai",
    baseUrl: "https://opencode.ai/inference/go/openai/v1",
  };
  assert.equal(providerHeaderDraft(saved).overrides.size, 0);
  const headers = [
    { name: "user-AGENT", value: "client/1" },
    { name: "X-OpenCode-Session" },
    { name: "X-Extra" },
  ];
  const draft = providerHeaderDraft({ ...saved, headers });
  assert.deepEqual(draft.headers, [headers[2]]);
  assert.deepEqual(draft.overrides.get("user-agent"), headers[0]);
  assert.deepEqual(draft.overrides.get("x-opencode-session"), headers[1]);
});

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
  assert.equal(options("fl").testModel.id, "flash");
});

test("自定义模型独立于搜索，支持已有模型的前缀、完整大小写和可选参数", () => {
  const model = { custom: true, id: "Acme/Model-V2" };
  assert.equal(customModelError(model), undefined);
  assert.equal(
    customModelError({
      ...model,
      label: "测试模型",
      contextWindow: 128000,
      maxOutputTokens: 32000,
      maxImages: 8,
      maxImageDimension: 1024,
      compactionThreshold: 80000,
    }),
    undefined,
  );
  for (const id of ["", "gpt-4o-mini-tts", "bad id", "x".repeat(257)])
    assert.equal(customModelError({ ...model, id })?.field, "id");
  assert.equal(
    customModelError({ ...model, maxImages: 1.5 })?.field,
    "maxImages",
  );
  assert.equal(
    customModelError({ ...model, maxImageDimension: 256 })?.field,
    "maxImageDimension",
  );
  assert.equal(
    customModelError({ ...model, contextWindow: 8192, maxOutputTokens: 16384 })
      ?.field,
    "maxOutputTokens",
  );
  assert.equal(
    customModelError({
      ...model,
      contextWindow: 8192,
      compactionThreshold: 8192,
    })?.field,
    "compactionThreshold",
  );
  assert.equal(
    getTestModelOptions([{ id: model.id + "-lite" }, model], model.id, model.id)
      .testModel,
    model,
  );
});

test("自定义模型 Token 数支持 K、M，重开不丢精度", () => {
  assert.equal(parseModelTokens(" 128k "), 128000);
  assert.equal(parseModelTokens("1M"), 1000000);
  assert.equal(parseModelTokens(""), undefined);
  for (const count of [8192, 256000, 1048576, 1000000])
    assert.equal(parseModelTokens(modelTokensText(count)), count);
  for (const value of ["1.2", "5Ki", "5k,8K", "-1", "3e6"])
    assert.equal(
      customModelError({ id: "x", contextWindow: parseModelTokens(value) })
        ?.field,
      "contextWindow",
    );
});

test("拉取保留自定义、语音和默认模型，测试连通还保留未返回的其余草稿", () => {
  const custom = {
    id: "Acme/Model",
    custom: true,
    maxImages: 8,
    contextWindow: 128000,
  };
  const voice = { id: "voice", kind: "speech" };
  const old = { id: "removed" };
  const preferred = { id: "preferred" };
  const draft = [old, custom, voice, preferred];
  const fetched = [
    { id: "Acme/Model", contextWindow: 5000 },
    { id: "new" },
    { id: "voice" },
  ];
  assert.deepEqual(mergeProviderModels(draft, fetched, false, preferred.id), [
    custom,
    voice,
    preferred,
    { id: "new" },
  ]);
  assert.deepEqual(mergeProviderModels(draft, fetched, true), [
    ...draft,
    { id: "new" },
  ]);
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

test("只有支持独立订阅接口的预设展示计费方式，保存的两类地址都能识别", () => {
  const endpoints = {
    opencode: [
      "https://opencode.ai/inference/openai/v1",
      "https://opencode.ai/inference/go/openai/v1",
      "Go 订阅",
    ],
    stepfun: [
      "https://api.stepfun.com/v1",
      "https://api.stepfun.com/step_plan/v1",
      "Step Plan 订阅",
    ],
    hunyuan: [
      "https://tokenhub.tencentmaas.com/v1",
      "https://tokenhub.tencentmaas.com/plan/v3",
      "Token Plan 企业版",
    ],
  };
  for (const preset of LLM_PROVIDERS) {
    const { id, baseUrl } = preset;
    if (!endpoints[id]) {
      assert.equal(providerBilling(preset, baseUrl), undefined, id);
      continue;
    }
    const [paid, plan, label] = endpoints[id];
    assert.equal(preset.protocol, "openai");
    assert.equal(baseUrl, paid);
    assert.ok(
      preset.defaultModel && preset.models.includes(preset.defaultModel),
    );
    const billing = providerBilling(preset, paid);
    assert.equal(billing.value, paid);
    assert.equal(billing.subscribed, false);
    assert.deepEqual(billing.items, [
      { value: paid, label: "按量付费" },
      { value: plan, label },
    ]);
    for (const address of [plan, plan + "/", plan + "/chat/completions/"]) {
      const selected = providerBilling(preset, address);
      assert.equal(selected.value, plan);
      assert.equal(selected.subscribed, true);
      assert.deepEqual(providerIcon(address), { symbol: id });
    }
  }
  const tencent = LLM_PROVIDERS.find(({ id }) => id === "hunyuan");
  assert.deepEqual(tencent.subscription.models, ["auto"]);
  assert.equal(tencent.subscription.separateKey, true);
});

test("手动地址保留自定义状态，同名自定义供应商不自动套用官方计费选项", () => {
  const preset = LLM_PROVIDERS.find(({ id }) => id === "opencode");
  const plan = preset.subscription.baseUrl;
  for (const address of [
    "",
    "https://opencode.ai/proxy",
    plan + "?region=cn",
    plan.replace("opencode.ai", "other.test"),
  ]) {
    const billing = providerBilling(preset, address);
    assert.equal(billing.value, "custom");
    assert.equal(billing.subscribed, false);
    assert.ok(billing.items.some((item) => item.label === "自定义地址"));
  }
  assert.equal(providerBilling(undefined, plan), undefined);
});
