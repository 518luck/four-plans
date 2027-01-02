import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";
import { runAgent } from "../src/agent/loop.ts";

test("chat.tool_failed 带工具名、调用编号、会话与请求标识，仍保留脱敏异常", async (t) => {
  const warnings = [];
  t.onTestFinished(() => vi.restoreAllMocks());
  vi.spyOn(logger, "warn").mockImplementation((entry) => warnings.push(entry));
  const callId = crypto.randomUUID();
  const lookup = {
    name: "lookup",
    label: "查询",
    description: "查看编号",
    parameters: { type: "object", properties: {} },
    execute: async () => {
      throw new Error("查询失败 token=private-token");
    },
  };
  const modelRoute = {
    id: "script",
    provider: "fixture",
    contextWindow: 8000,
    maxTokens: 1000,
  };
  const toolCall = {
    type: "toolCall",
    name: "lookup",
    arguments: {},
    id: callId,
  };
  const reply = (body, stopReason) => ({
    role: "assistant",
    api: "openai-completions",
    provider: modelRoute.provider,
    model: modelRoute.id,
    content: typeof body === "string" ? [{ type: "text", text: body }] : [body],
    stopReason,
    usage: { input: 0, output: 0, totalTokens: 0, cacheRead: 0, cacheWrite: 0 },
  });
  const replies = [reply(toolCall, "toolUse"), reply("已收到结果", "stop")];
  const provider = {
    model: modelRoute,
    async *stream() {
      const next = replies.shift();
      yield { type: "done", reason: next.stopReason, message: next };
    },
  };
  await runAgent({
    ...provider,
    prompt: "查询",
    tools: [lookup],
    trajectory: {
      run: { id: "chat-request-1", state: "running", records: [] },
      begin() {},
      finishMessage() {},
      update() {},
      toolStart() {},
      toolCheck() {},
      toolEnd() {},
    },
  });
  assert.equal(warnings.length, 1);
  const [warning] = warnings;
  assert.equal(warning.event, "chat.tool_failed");
  assert.equal(warning.tool, "lookup");
  assert.equal(warning.toolCallId, callId);
  assert.equal(warning.requestId, "chat-request-1");
  assert.ok(warning.sessionId);
  assert.equal(warning.errorType, "Error");
  assert.match(warning.message, /查询失败/);
  assert.doesNotMatch(JSON.stringify(warning), /private-token/);
});
