import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contentText,
  createFauxCore,
  fauxAssistantMessage,
  fauxToolCall,
  getCurrentSystemPrompt,
  getCurrentTools,
} from "@earendil-works/pi-ai";
import { withExtensions } from "../src/agent/extensions.ts";
import { runAgent } from "../src/agent/loop.ts";

function scriptedModel(...replies) {
  const faux = createFauxCore({});
  const requests = [];
  faux.setResponses(
    replies.map((reply) => ({ messages }) => {
      // Pi appends the reply and tool results to this array as the loop advances.
      requests.push([...messages]);
      return reply;
    }),
  );
  return {
    provider: { model: faux.getModel(), stream: faux.stream },
    requests,
  };
}

test("the Pi loop chats with just a model, stream and prompt", async () => {
  const { provider, requests } = scriptedModel(fauxAssistantMessage("你好！"));
  const answer = await runAgent({ ...provider, prompt: "你好" });
  const [received] = requests;
  assert.equal(answer.text, "你好！");
  assert.deepEqual(
    received.map(({ role, content }) => [role, content]),
    [["user", "你好"]],
  );
  assert.deepEqual(getCurrentTools(received), []);
});

test("extensions supply history, instructions and a callable tool for only one turn", async () => {
  const { provider, requests } = scriptedModel(
    fauxAssistantMessage(fauxToolCall("lookup", {}), { stopReason: "toolUse" }),
    fauxAssistantMessage("编号为 42。"),
    fauxAssistantMessage("再见"),
  );
  const tool = {
    name: "lookup",
    label: "查询",
    description: "查看编号",
    parameters: { type: "object", properties: {} },
    execute: async () => ({ content: [{ type: "text", text: "42" }] }),
  };
  const turn = { prompt: "查编号", inputBudget: 2048 };
  const deltas = [];
  let closed = 0;
  const answer = await withExtensions(
    [
      () => ({
        system: "简短回复",
        transformHistory: (history) => history.slice(-1),
      }),
      async () => ({
        system: "当前项目 A",
        tools: [tool],
        toolPrompt: "用工具查询",
        close: () => {
          closed++;
        },
      }),
    ],
    turn,
    async (ext) => {
      const input = ext.prepare([
        { role: "user", content: "早期内容" },
        { role: "assistant", content: "查什么？" },
      ]);
      return runAgent({
        ...provider,
        ...input,
        onDelta: (text) => deltas.push(text),
      });
    },
  );
  assert.equal(closed, 1);
  assert.equal(answer.text, "编号为 42。");
  assert.equal(deltas.join(""), answer.text);
  const [first, second] = requests;
  assert.equal(
    getCurrentSystemPrompt(first),
    "简短回复\n当前项目 A\n用工具查询",
  );
  assert.deepEqual(
    getCurrentTools(first).map(({ name }) => name),
    ["lookup"],
  );
  assert.deepEqual(
    first.filter((m) => m.role !== "system").map((m) => contentText(m.content)),
    ["查什么？", "查编号"],
  );
  assert.equal(second.at(-1).role, "toolResult");
  assert.equal(contentText(second.at(-1).content), "42");

  await runAgent({ ...provider, prompt: "再见" });
  assert.equal(getCurrentSystemPrompt(requests[2]), "");
  assert.deepEqual(getCurrentTools(requests[2]), []);
});

test("a tool that no longer fits after loading history leaves no instructions behind", async () => {
  await withExtensions(
    [
      () => ({
        system: "保留",
        tools: [
          { name: "demo", description: "演示", parameters: { type: "object" } },
        ],
        toolPrompt: "使用演示工具",
      }),
    ],
    { prompt: "你好", inputBudget: 512 },
    async (ext) => {
      const initial = ext.prepare();
      assert.equal(initial.tools.length, 1);
      assert.match(initial.system, /使用演示工具/);
      assert.equal(initial.systemWithoutTools, "保留");
      const final = ext.prepare([{ role: "user", content: "旧".repeat(512) }]);
      assert.deepEqual(final.tools, []);
      assert.equal(final.system, "保留");
    },
  );
});

test("extensions release resources on setup and model errors, preserving the original error", async () => {
  const closed = [];
  const turn = { prompt: "你好", inputBudget: 1024 };
  const source = async () => ({
    close: async () => {
      closed.push("closed");
    },
  });
  const broken = () => {
    throw new Error("setup failed");
  };
  await assert.rejects(
    withExtensions([broken, source], turn, async () =>
      assert.fail("must not start"),
    ),
    /setup failed/,
  );
  assert.deepEqual(closed, ["closed"]);

  await assert.rejects(
    withExtensions(
      [
        source,
        () => ({
          close() {
            throw new Error("close failed");
          },
        }),
      ],
      turn,
      async () => {
        throw new Error("model failed");
      },
    ),
    /model failed/,
  );
  assert.deepEqual(closed, ["closed", "closed"]);
});
