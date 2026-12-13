import assert from "node:assert/strict";
import { test } from "node:test";
import { getChatModels } from "../src/aiChatModels.ts";
import {
  chatContext,
  formatDuration,
  modelWindow,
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
  assert.equal(modelWindow(saved, found).contextWindow, 1_048_576);
  assert.equal(modelWindow(saved, found).catalogWindow, false);
  assert.equal(
    modelWindow({ contextWindow: 32_000 }, found).contextWindow,
    32_000,
  );
  const input = modelWindow(undefined, { inputTokenLimit: 16_000 });
  assert.equal(input.contextWindow, undefined);
  assert.equal(input.inputTokenLimit, 16_000);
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
