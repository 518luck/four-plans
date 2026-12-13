import assert from "node:assert/strict";
import { test } from "node:test";
import { getChatModels } from "../src/aiChatModels.ts";
import { chatContext } from "../src/chatContext.ts";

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
    getChatModels([provider], null, { providerId: provider.id, model });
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
