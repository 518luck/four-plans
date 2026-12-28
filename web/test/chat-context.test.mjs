// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { modelWindow, compactionPlan } from "../../shared/chatWindow.mts";
import { getChatModels } from "../src/aiChatModels.ts";
import {
  chatContext,
  formatDuration,
  formatTokens,
  outputSpeed,
} from "../src/chatContext.ts";

test("each chat uses its last context and the active model window, never the sum of turn costs", () => {
  const provider = {
    id: "deepseek",
    name: "DeepSeek",
    protocol: "openai",
    models: [
      { id: "deepseek-flash", catalogContextWindow: 1_000_000 },
      { id: "smaller", contextWindow: 32_000 },
      { id: "unknown", inputTokenLimit: 16_000 },
    ],
  };
  const select = (model) =>
    modelWindow(
      getChatModels([provider], null, { providerId: provider.id, model }).spec,
    );
  const large = select("deepseek-flash");
  const small = select("smaller");
  assert.ok(large.catalogWindow);
  assert.equal(formatTokens(large.contextWindow), "1M");
  assert.equal(formatTokens(small.contextWindow), "32K");
  assert.equal(small.catalogWindow, false);
  const chat = [
    { usage: { contextTokens: 28_000 } },
    { role: "user" },
    { usage: { contextTokens: 4_000, turn: { totalTokens: 16_000 } } },
  ];
  assert.equal(chatContext(chat, large.contextWindow).label, "0.4%");
  assert.equal(chatContext(chat, small.contextWindow).label, "12.5%");
  assert.equal(chatContext([], small.contextWindow).label, "0%");
  assert.equal(chatContext(chat, select("unknown").contextWindow).label, "—");
  assert.equal(
    chatContext([{ role: "assistant" }], small.contextWindow).label,
    "—",
  );
  const short = chatContext(
    [{ usage: { contextTokens: 300, estimated: true } }],
    large.contextWindow,
  );
  assert.equal(short.label, "<0.1%");
  assert.equal(short.estimated, true);
});

test("provider reports override references and input limits stay separate", () => {
  const saved = { catalogContextWindow: 1_000_000 };
  const found = { contextWindow: 1_048_576 };
  assert.equal(modelWindow({ ...saved, ...found }).contextWindow, 1_048_576);
  assert.equal(modelWindow({ ...saved, ...found }).catalogWindow, false);
  assert.equal(
    modelWindow({ ...saved, contextWindow: 32_000 }).contextWindow,
    32_000,
  );
  const input = modelWindow({ inputTokenLimit: 16_000 });
  assert.equal(input.contextWindow, undefined);
  assert.equal(input.inputTokenLimit, 16_000);
});

test("压缩按当前模型的有效上限和压缩设置推算，窗口未知时不推算阈值", () => {
  const defaults = {
    enabled: true,
    reserveTokens: 16_384,
    keepRecentTokens: 20_000,
  };
  const model = { catalogContextWindow: 1_000_000 };
  assert.deepEqual(compactionPlan(model, defaults), {
    limit: 1_000_000,
    settings: defaults,
    threshold: 983_616,
  });
  assert.equal(
    compactionPlan({ ...model, contextWindow: 128_000 }, defaults).threshold,
    111_616,
  );
  const reduced = compactionPlan({ ...model, inputTokenLimit: 8192 }, defaults);
  assert.equal(reduced.threshold, 6144);
  assert.equal(reduced.settings.keepRecentTokens, 4096);
  assert.equal(
    compactionPlan({ inputTokenLimit: 8192 }, defaults).threshold,
    reduced.threshold,
  );
  assert.equal(compactionPlan({ id: "unknown" }, defaults), undefined);
});

test("单模型压缩阈值独立于窗口和输入预算，并受实际可用上限约束", () => {
  const defaults = {
    enabled: true,
    reserveTokens: 16_384,
    keepRecentTokens: 20_000,
  };
  const model = { id: "custom", custom: true, compactionThreshold: 128_000 };
  const manual = compactionPlan(model, defaults);
  assert.equal(manual.threshold, 128_000);
  assert.equal(manual.limit, undefined);
  assert.equal(modelWindow(model).contextWindow, undefined);
  const large = compactionPlan({ ...model, contextWindow: 512_000 }, defaults);
  assert.equal(large.threshold, 128_000);
  assert.equal(large.limit, 512_000);
  assert.deepEqual(large.settings, defaults);
  const smaller = compactionPlan(
    { ...model, catalogContextWindow: 512_000, inputTokenLimit: 128_000 },
    defaults,
  );
  assert.equal(smaller.threshold, 111_616);
  assert.equal(smaller.limit, 128_000);
});

test("turn speed counts only reported output over the entire elapsed time", () => {
  const turn = { totalTokens: 2_000, output: 125 };
  const timing = { firstTextMs: 550, elapsedMs: 2_000 };
  assert.equal(outputSpeed({ turn, timing }), 62.5);
  assert.equal(outputSpeed({ turn, timing: { elapsedMs: 0 } }), undefined);
  assert.equal(
    outputSpeed({ turn: { ...turn, partial: true }, timing }),
    undefined,
  );
  assert.equal(outputSpeed({ timing }), undefined);
  assert.equal(outputSpeed({ turn }), undefined);
  assert.equal(formatDuration(0), "<1 ms");
  assert.equal(formatDuration(timing.firstTextMs), "550 ms");
  assert.equal(formatDuration(1_580), "1.58 s");
});
