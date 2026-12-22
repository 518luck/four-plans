import assert from "node:assert/strict";
import { test } from "node:test";
import { extractTextContent as contentText } from "@deepseek-ai/dsh-llm/message";
import { withExtensions } from "../src/agent/extensions.ts";
import { runAgent } from "../src/agent/loop.ts";

const lookup = {
  name: "lookup",
  label: "查询",
  description: "查看编号",
  parameters: { type: "object", properties: {} },
  execute: async () => ({ content: [{ type: "text", text: "42" }] }),
};

const modelRoute = {
  id: "script",
  provider: "fixture",
  contextWindow: 8000,
  maxTokens: 1000,
};
const fauxText = (text) => ({ type: "text", text });
const fauxToolCall = (name, args) => ({
  type: "toolCall",
  name,
  arguments: args,
  id: crypto.randomUUID(),
});
function fauxAssistantMessage(body, options = {}) {
  return {
    role: "assistant",
    api: "openai-completions",
    provider: modelRoute.provider,
    model: modelRoute.id,
    content: typeof body === "string" ? [fauxText(body)] : [body].flat(),
    stopReason: "stop",
    usage: { input: 0, output: 0, totalTokens: 0, cacheRead: 0, cacheWrite: 0 },
    ...options,
  };
}

function scriptedModel(...replies) {
  const requests = [];
  const stream = async function* (_, context) {
    requests.push(context);
    const reply = replies.shift();
    assert.ok(reply, "unexpected extra model request");
    if (reply.stopReason === "error") yield { type: "error", error: reply };
    else yield { type: "done", reason: reply.stopReason, message: reply };
  };
  return { provider: { model: modelRoute, stream }, requests };
}

test("the DSH loop chats with just a model, stream and prompt", async () => {
  const { provider, requests } = scriptedModel(fauxAssistantMessage("你好！"));
  const answer = await runAgent({ ...provider, prompt: "你好" });
  const [received] = requests;
  assert.equal(answer.text, "你好！");
  assert.deepEqual(
    received.messages.map(({ role, content }) => [role, contentText(content)]),
    [["user", "你好"]],
  );
  assert.deepEqual(received.tools, []);
});

test("extensions supply history, instructions and a callable tool for only one turn", async () => {
  const { provider, requests } = scriptedModel(
    fauxAssistantMessage(fauxToolCall("lookup", {}), { stopReason: "toolUse" }),
    fauxAssistantMessage("编号为 42。"),
    fauxAssistantMessage("再见"),
  );
  const turn = { prompt: "查编号", inputBudget: 2048 };
  const deltas = [];
  let closed = 0;
  const answer = await withExtensions(
    [
      () => ({
        system: "简短回复",
        transformHistory: ({ history, summary }) => ({
          history: history.slice(-1),
          summary,
        }),
      }),
      async () => ({
        system: "当前项目 A",
        tools: [lookup],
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
    contentText(first.messages[0].content),
    "简短回复\n当前项目 A\n用工具查询",
  );
  assert.deepEqual(
    first.tools.map(({ name }) => name),
    ["lookup"],
  );
  assert.deepEqual(
    first.messages
      .filter((m) => m.role !== "system")
      .map((m) => contentText(m.content)),
    ["查什么？", "查编号"],
  );
  assert.equal(second.messages.at(-1).role, "tool");
  assert.equal(contentText(second.messages.at(-1).content), "42");

  await runAgent({ ...provider, prompt: "再见" });
  assert.equal(
    requests[2].messages.some((m) => m.role === "system"),
    false,
  );
  assert.deepEqual(requests[2].tools, []);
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

test("duplicate tool names are rejected before dispatch and acquired resources close", async () => {
  const tools = [lookup, { ...lookup, description: "查询天气" }];
  const { provider, requests } = scriptedModel(
    fauxAssistantMessage("不应调用"),
  );
  let closed = 0;
  const load = (tool) => () => ({
    tools: [tool],
    close: () => {
      closed++;
    },
  });
  for (const second of [load(tools[1]), { connect: load(tools[1]) }]) {
    await assert.rejects(
      withExtensions(
        [load(tools[0]), second],
        { prompt: "查编号", inputBudget: 2048 },
        async (ext) => ext.prepare(),
      ),
      /lookup/,
    );
  }
  assert.equal(closed, 4);
  await assert.rejects(
    runAgent({ ...provider, prompt: "查编号", tools }),
    /lookup/,
  );
  assert.equal(requests.length, 0);
});

test("the last message may carry all or just the rest of the answer after a tool", async () => {
  for (const prefix of ["", "编号"]) {
    const { provider } = scriptedModel(
      fauxAssistantMessage([fauxText("我来查。"), fauxToolCall("lookup", {})], {
        stopReason: "toolUse",
      }),
    );
    const chunks = [];
    let first = true;
    const stream = (...args) => {
      if (first) {
        first = false;
        return provider.stream(...args);
      }
      const output = [];
      if (prefix) {
        const partial = fauxAssistantMessage(prefix, { stopReason: "pending" });
        output.push({ type: "start", partial });
        output.push({
          type: "text_delta",
          contentIndex: 0,
          delta: prefix,
          partial,
        });
      }
      output.push({
        type: "done",
        reason: "stop",
        message: fauxAssistantMessage("编号为 42。"),
      });
      return output;
    };
    const reply = await runAgent({
      model: provider.model,
      stream,
      prompt: "查编号",
      tools: [lookup],
      onDelta: (t) => chunks.push(t),
    });
    assert.equal(reply.text, "我来查。编号为 42。");
    assert.equal(chunks.join(""), reply.text);
  }
});

test("DSH runs a large parallel batch and continues when a later batch mixes blocked and new calls", async () => {
  const batch = (...ids) =>
    fauxAssistantMessage(
      ids.map((id) => fauxToolCall("lookup", { id })),
      { stopReason: "toolUse" },
    );
  const { provider, requests } = scriptedModel(
    batch(1, 2, 3, 4),
    batch(1),
    batch(1, 5),
    fauxAssistantMessage("结束"),
  );
  const calls = [];
  const counted = {
    ...lookup,
    execute: (_, { id }) => {
      calls.push(id);
      return lookup.execute();
    },
  };
  const answer = await runAgent({
    ...provider,
    prompt: "查编号",
    tools: [counted],
  });
  assert.equal(answer.text, "结束");
  assert.deepEqual(calls, [1, 2, 3, 4, 5]);
  assert.deepEqual(
    requests
      .at(-1)
      .messages.filter((m) => m.role === "tool")
      .map((m) => m.isError),
    [false, false, false, false, true, true, false],
  );
});

test("unusable local instructions do not start remote extensions", async () => {
  let connections = 0;
  await assert.rejects(
    withExtensions(
      [
        {
          connect: () => {
            connections++;
            return {};
          },
        },
        () => ({ system: "超".repeat(512) }),
      ],
      { prompt: "你好", inputBudget: 512 },
      async () => assert.fail("must not run"),
    ),
    /输入上限/,
  );
  assert.equal(connections, 0);
});

test("tool results displace old history before the current question, and fail if too large on their own", async () => {
  const turn = { prompt: "查编号", inputBudget: 512 };
  const original = [
    { role: "user", content: "旧".repeat(300) },
    { role: "assistant", content: "记下了。" },
  ];
  for (const size of [150, 600]) {
    const { provider, requests } = scriptedModel(
      fauxAssistantMessage(fauxToolCall("lookup", {}), {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage("完成"),
    );
    const tool = {
      ...lookup,
      execute: async () => ({
        content: [{ type: "text", text: "新".repeat(size) }],
      }),
    };
    const result = withExtensions(
      [() => ({ system: "回答问题", tools: [tool] })],
      turn,
      async (ext) => runAgent({ ...provider, ...ext.prepare(original) }),
    );
    if (size > turn.inputBudget) {
      await assert.rejects(result, /工具.*输入上限/);
      assert.equal(requests.length, 1);
    } else {
      assert.equal((await result).text, "完成");
      assert.equal(
        requests[0].messages.filter((m) => m.role === "user").length,
        2,
      );
      assert.deepEqual(
        requests[1].messages
          .filter((m) => m.role === "user")
          .map((m) => contentText(m.content)),
        [turn.prompt],
      );
      assert.equal(
        contentText(requests[1].messages.at(-1).content),
        "新".repeat(size),
      );
    }
    assert.equal(original.length, 2);
  }
});

test("Watchdog blocks equivalent calls in a batch and across steps, resetting on the next user turn", async () => {
  let count = 0;
  const tool = {
    ...lookup,
    execute: async () => {
      count++;
      return lookup.execute();
    },
  };
  const call = (args) => fauxToolCall("lookup", args);
  const { provider, requests } = scriptedModel(
    fauxAssistantMessage(
      [call({ a: { x: 1, y: 2 } }), call({ a: { y: 2, x: 1 } })],
      { stopReason: "toolUse" },
    ),
    fauxAssistantMessage(call({ a: { x: 1, y: 2 } }), {
      stopReason: "toolUse",
    }),
    fauxAssistantMessage("收到"),
    fauxAssistantMessage(call({ a: { x: 1, y: 2 } }), {
      stopReason: "toolUse",
    }),
    fauxAssistantMessage("再次查询"),
  );
  const run = () => runAgent({ ...provider, tools: [tool], prompt: "查一下" });
  assert.equal((await run()).text, "收到");
  assert.equal(count, 1);
  const errors = requests[2].messages.filter(
    (m) => m.role === "tool" && m.isError,
  );
  assert.equal(errors.length, 2);
  assert.match(JSON.stringify(errors), /拦截本轮重复/);
  await run();
  assert.equal(count, 2);
});

test("仍可见的技能页、同批请求和成功执行的脚本不能重复调用", async () => {
  const calls = [];
  const read = () => fauxToolCall("load_skill", { name: "office-pptx" });
  const run = () => fauxToolCall("run_skill", { outputs: ["示例.pptx"] });
  const { provider, requests } = scriptedModel(
    fauxAssistantMessage([read(), read()], { stopReason: "toolUse" }),
    fauxAssistantMessage([read(), run()], { stopReason: "toolUse" }),
    fauxAssistantMessage(run(), { stopReason: "toolUse" }),
    fauxAssistantMessage("完成"),
  );
  const tools = ["load_skill", "run_skill"].map((name) => ({
    ...lookup,
    name,
    execute() {
      calls.push(name);
      return lookup.execute();
    },
  }));
  await runAgent({ ...provider, tools, prompt: "生成演示文稿" });
  assert.deepEqual(calls, ["load_skill", "run_skill"]);
  assert.deepEqual(
    requests
      .at(-1)
      .messages.filter((m) => m.role === "tool")
      .map((m) => m.isError),
    [false, true, true, false, true],
  );
});

test("Watchdog allows one failure retry or fresh lookup, and never dispatches a third identical request", async () => {
  for (const first of ["throw", "error", "same", "changed"]) {
    let calls = 0;
    const tool = {
      ...lookup,
      execute: async () => {
        calls++;
        if (calls === 1 && first === "throw") throw new Error("临时失败");
        if (calls === 1 && first === "error")
          return {
            isError: true,
            content: [{ type: "text", text: "服务异常" }],
          };
        return {
          content: [
            {
              type: "text",
              text: first === "changed" && calls === 2 ? "已更新" : "原始结果",
            },
          ],
        };
      },
    };
    const step = () =>
      fauxAssistantMessage(fauxToolCall("lookup", {}), {
        stopReason: "toolUse",
      });
    const { requests, provider } = scriptedModel(
      step(),
      step(),
      step(),
      fauxAssistantMessage("完毕"),
    );
    await runAgent({
      ...provider,
      tools: [tool],
      refreshableTools: ["same", "changed"].includes(first) ? ["lookup"] : [],
      prompt: "复查",
    });
    assert.equal(calls, 2, first);
    assert.match(
      JSON.stringify(requests[2].messages.at(-1).content),
      first === "same"
        ? /完全相同/
        : first === "changed"
          ? /已更新/
          : /原始结果/,
    );
    assert.equal(requests[3].messages.at(-1).isError, true);
  }
});

test("DSH routes malformed arguments through validation without running the tool or exposing private diagnostics", async () => {
  const { provider, requests } = scriptedModel(
    fauxAssistantMessage("请修正参数"),
  );
  let count = 0;
  const tool = {
    ...lookup,
    execute: async () => {
      count++;
      return lookup.execute();
    },
  };
  const call = {
    ...fauxToolCall("lookup", {}),
    argumentsError: "malformed-private-token",
  };
  const message = fauxAssistantMessage([call], { stopReason: "toolUse" });
  let first = true;
  const stream = (...args) => {
    if (!first) return provider.stream(...args);
    first = false;
    const output = [];
    output.push({ type: "toolcall_start", contentIndex: 0, partial: message });
    output.push({
      type: "toolcall_delta",
      contentIndex: 0,
      partial: message,
      delta: "malformed-private-token",
    });
    output.push({
      type: "toolcall_end",
      contentIndex: 0,
      toolCall: call,
      partial: message,
    });
    output.push({ type: "done", reason: "toolUse", message });
    return output;
  };
  const answer = await runAgent({
    ...provider,
    stream,
    tools: [tool],
    prompt: "查询",
  });
  assert.equal(answer.text, "请修正参数");
  assert.equal(count, 0);
  assert.equal(requests.length, 1);
  const result = requests[0].messages.at(-1);
  assert.equal(result.role, "tool");
  assert.equal(result.isError, true);
  assert.match(contentText(result.content), /Invalid arguments/);
  assert.doesNotMatch(JSON.stringify(result), /malformed-private-token/);
});

test("禁用工具后拒绝供应商再次下发的调用", async () => {
  let executed = 0;
  const { provider, requests } = scriptedModel(
    fauxAssistantMessage("", {
      stopReason: "error",
      errorMessage: "tools unsupported",
    }),
    fauxAssistantMessage(fauxToolCall("lookup", {}), { stopReason: "toolUse" }),
    fauxAssistantMessage("不应续跑"),
  );
  await assert.rejects(
    runAgent({
      ...provider,
      prompt: "查询",
      tools: [
        {
          ...lookup,
          execute: async () => {
            executed++;
            return lookup.execute();
          },
        },
      ],
      withoutTools: () => ({ stream: provider.stream, system: "仅文本" }),
    }),
    /工具已禁用/,
  );
  assert.equal(executed, 0);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1].tools, []);
});

test("工具校验失败脱敏，模型续轮和 DSH 日志都不回显凭据", async (t) => {
  const { transientAgent } = await import("../src/agent/runtime.ts");
  const { provider, requests } = scriptedModel(
    fauxAssistantMessage(fauxToolCall("lookup", { token: "review-marker" }), {
      stopReason: "toolUse",
    }),
    fauxAssistantMessage("参数有误"),
  );
  const runtime = await transientAgent(
    provider.model.provider,
    provider.model.id,
  );
  t.after(() => runtime.close());
  let executed = 0;
  await runAgent({
    ...provider,
    prompt: "查询",
    turn: {
      ...runtime,
      controller: new AbortController(),
      enqueue: () =>
        runtime.agent.followup({
          id: "test",
          role: "user",
          source: { kind: "user" },
          content: [{ type: "text", text: "查询" }],
        }),
    },
    tools: [
      {
        ...lookup,
        parameters: {
          type: "object",
          properties: { limit: { type: "integer" } },
          required: ["limit"],
        },
        execute: async () => {
          executed++;
          return lookup.execute();
        },
      },
    ],
  });
  assert.equal(executed, 0);
  const result = runtime.agent.session
    .snapshotEvents()
    .find((e) => e.type === "tool/result").data.message;
  assert.equal(result.isError, true);
  assert.doesNotMatch(
    JSON.stringify(runtime.agent.session.snapshotEvents()),
    /review-marker/,
  );
  assert.doesNotMatch(
    JSON.stringify(requests[1].messages.at(-1)),
    /review-marker/,
  );
});

for (const reason of ["stop", "length"])
  test("静默溢出 " + reason + " 重试不带失败消息", async () => {
    const requests = [];
    const model = { ...modelRoute, contextWindow: 8000 };
    const result = await runAgent({
      model,
      prompt: "查询",
      stream: (_, context) => {
        requests.push(context.messages.map((m) => m.role));
        const first = requests.length === 1;
        const r = first
          ? fauxAssistantMessage("", { stopReason: reason })
          : fauxAssistantMessage("完成");
        const input = first ? (reason === "stop" ? 8100 : 8000) : 100;
        r.usage = {
          ...r.usage,
          input,
          output: first ? 0 : 1,
          totalTokens: input + (first ? 0 : 1),
        };
        const stream = [];
        stream.push({ type: "done", reason: r.stopReason, message: r });
        return stream;
      },
      recover: async () => ({ history: [], system: "摘要" }),
    });
    assert.deepEqual(requests, [["user"], ["system", "user"]]);
    assert.equal(result.text, "完成");
    assert.equal(result.usage.length, 2);
  });

test("工具结果挤出旧历史后，下一步不再按被移除的内容扣减输出额度", async () => {
  const call = fauxAssistantMessage(fauxToolCall("lookup", {}), {
    stopReason: "toolUse",
  });
  call.usage = { ...call.usage, input: 5590, output: 10, totalTokens: 5600 };
  const { provider, requests } = scriptedModel(
    call,
    fauxAssistantMessage("完成"),
  );
  const tool = {
    ...lookup,
    execute: async () => ({ content: [fauxText("新".repeat(1700))] }),
  };
  const budgets = [];
  await withExtensions(
    [() => ({ tools: [tool] })],
    { prompt: "查询", inputBudget: 7000 },
    (ext) =>
      runAgent({
        ...provider,
        ...ext.prepare([
          { role: "user", content: "旧".repeat(5500) },
          { role: "assistant", content: "知道了" },
        ]),
        stream(model, context) {
          budgets.push(model.maxTokens);
          return provider.stream(model, context);
        },
      }),
  );
  assert.equal(requests[0].messages.length, 3);
  assert.deepEqual(
    requests[1].messages.map((m) => m.role),
    ["user", "assistant", "tool"],
  );
  assert.equal(budgets[1], modelRoute.maxTokens);
});

test("工具执行后应急压缩会按新历史重新计算输出额度", async () => {
  const call = fauxAssistantMessage(fauxToolCall("lookup", {}), {
    stopReason: "toolUse",
  });
  call.usage = { ...call.usage, input: 7790, output: 10, totalTokens: 7800 };
  const { provider, requests } = scriptedModel(
    call,
    fauxAssistantMessage("", {
      stopReason: "error",
      errorMessage: "context length exceeded",
    }),
    fauxAssistantMessage("完成"),
  );
  const budgets = [];
  const result = await runAgent({
    ...provider,
    stream: (model, context) => {
      budgets.push(model.maxTokens);
      return provider.stream(model, context);
    },
    history: [{ role: "user", content: "较早的记录" }],
    prompt: "查询",
    tools: [lookup],
    recover: async () => ({ history: [], system: "摘要" }),
  });
  assert.equal(result.text, "完成");
  assert.deepEqual(
    requests[2].messages.map((m) => m.role),
    ["system", "user", "assistant", "tool"],
  );
  assert.equal(budgets[2], modelRoute.maxTokens);
});

test("隐藏敏感参数的错误详情时仍会停止反复调用", async () => {
  const request = () =>
    fauxAssistantMessage(fauxToolCall("lookup", { token: "private-value" }), {
      stopReason: "toolUse",
    });
  const { provider, requests } = scriptedModel(
    request(),
    request(),
    request(),
    fauxAssistantMessage("不应再请求"),
  );
  await assert.rejects(
    runAgent({ ...provider, prompt: "查询", tools: [lookup] }),
    /重复相同/,
  );
  assert.equal(requests.length, 3);
  const warning = requests[2].messages.at(-1);
  assert.match(contentText(warning.content), /已隐藏/);
  assert.doesNotMatch(JSON.stringify(warning), /private-value/);
});

test("unregistered tools and invalid arguments cannot bypass the turn watchdog", async () => {
  let runs = 0;
  const tool = {
    ...lookup,
    parameters: {
      type: "object",
      properties: { n: { type: "number" } },
      required: ["n"],
    },
    execute: async () => {
      runs++;
      return lookup.execute();
    },
  };
  for (const name of ["missing", "lookup"]) {
    const invalid = () =>
      fauxAssistantMessage(fauxToolCall(name, {}), { stopReason: "toolUse" });
    const { provider, requests } = scriptedModel(
      invalid(),
      invalid(),
      invalid(),
      invalid(),
      fauxAssistantMessage("too late"),
    );
    await assert.rejects(
      runAgent({ ...provider, prompt: "查询", tools: [tool] }),
      /重复相同/,
    );
    assert.equal(requests.length, 3);
    const correction = scriptedModel(
      invalid(),
      invalid(),
      fauxAssistantMessage(
        [fauxToolCall(name, {}), fauxToolCall("lookup", { n: 1 })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("done"),
    );
    assert.equal(
      (
        await runAgent({
          ...correction.provider,
          prompt: "查询",
          tools: [tool],
        })
      ).text,
      "done",
    );
  }
  assert.equal(runs, 2);
});

test("compression keeps the admitted tools and their prompts together", async () => {
  await withExtensions(
    [
      () => ({ tools: [lookup], toolPrompt: "use lookup" }),
      () => ({
        tools: [{ ...lookup, name: "big", description: "大".repeat(210) }],
        toolPrompt: "use big",
      }),
    ],
    { prompt: "查", inputBudget: 500 },
    async (ext) => {
      const first = ext.prepare([{ role: "user", content: "旧".repeat(230) }]);
      assert.deepEqual(first.tools, [lookup]);
      const next = ext.prepare(
        [],
        { instruction: "摘要", text: "旧" },
        first.tools,
      );
      assert.deepEqual(next.tools, first.tools);
      assert.match(next.system, /use lookup/);
      assert.doesNotMatch(next.system, /use big/);
    },
  );
});
