import assert from "node:assert/strict";
import { test } from "node:test";
import { chatEvents, completion } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

const tools = "/api/chat/tools";
const send = "/api/chat/send";
const sessions = "/api/chat/sessions";
const name = "generate_title";
const chat = { providerId: "chat", model: "deepseek-flash" };
const custom = { providerId: "titles", model: "small" };
const content = "您好！\n请帮我规划一个周末的苏州园林游览路线。";

async function setup(t, respond, contextWindow, handleStructuredLogs) {
  const calls = [];
  const f = await fixture(t, {
    handleStructuredLogs,
    outboundService: async (request) => {
      const body = await request.json();
      calls.push({ host: new URL(request.url).hostname, body });
      return respond(body, calls.length);
    },
  });
  const json = async (method, path, data, status = 200) => {
    const response = await f.send(method, path, data);
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  };
  await f.setup();
  for (const { providerId, model } of [chat, custom]) {
    await json("PUT", "/api/settings/llm-providers", {
      id: providerId,
      name: providerId,
      protocol: "openai",
      baseUrl: "https://" + providerId + ".test/v1",
      apiKey: "test-key",
      defaultModel: "default-model",
      models: [{ id: model, contextWindow }, { id: "speech", kind: "speech" }],
    });
  }
  const tool = async () =>
    (await json("GET", tools)).tools.find((item) => item.name === name);
  return { f, json, calls, tool };
}

test("无全局默认时按本轮实际模型概括完整问题，标题和回复一起保存", async (t) => {
  const { calls, json, tool } = await setup(t, (body, index) =>
    completion(
      index === 2 ? "标题：“苏州园林周末游”\n说明" : "先去拙政园。",
      body,
      [],
      {
        prompt_tokens: 20,
        completion_tokens: 5,
      },
    ),
  );
  assert.equal((await tool()).mode, "auto");
  assert.equal((await tool()).binding, undefined);
  const result = await json("POST", send, {
    ...chat,
    content,
    includeContext: false,
  });
  const { session, assistantMessage } = result;
  assert.equal(calls.length, 2);
  const title = calls[1].body;
  assert.equal(title.model, chat.model);
  assert.equal(title.tools, undefined);
  assert.match(title.messages[0].content, /标题/);
  assert.deepEqual(JSON.parse(title.messages[1].content), {
    question: content,
    answer: "先去拙政园。",
  });
  assert.deepEqual(title.thinking, { type: "disabled" });
  assert.equal(session.title, "苏州园林周末游");
  assert.equal(assistantMessage.content, "先去拙政园。");
  assert.equal(assistantMessage.usage.turn.totalTokens, 50);
  assert.equal(assistantMessage.usage.contextTokens, 25);
  const page = await json("GET", sessions + "/" + session.id + "/trajectory");
  const step = page.runs[0].records.at(-1);
  assert.equal(step.usage.totalTokens, 25);
  assert.equal(step.kind, name);
  assert.equal(step.text, session.title);
  assert.equal(step.prompt, title.messages[1].content);
  assert.equal(step.state, "complete");
  assert.ok(step.endedAt >= step.startedAt);
  assert.equal(page.runs[0].records.at(-2).usage.totalTokens, 25);
  const path = sessions + "/" + session.id;
  assert.deepEqual((await json("GET", path)).messages, [
    result.userMessage,
    assistantMessage,
  ]);
  assert.deepEqual((await json("GET", sessions + "?space=chat")).sessions, [
    session,
  ]);

  await json("PATCH", path, { title: "我自己的标题" });
  const next = await json("POST", send, {
    sessionId: session.id,
    content: "细说第二天",
  });
  assert.equal(next.session.title, "我自己的标题");
  assert.equal(calls.length, 3);
  const mascot = await json("POST", send, {
    ...chat,
    content,
    space: "mascot",
  });
  assert.equal(mascot.session.title, "您好");
  assert.equal(calls.length, 4);
  assert.deepEqual(
    calls[3].body.tools.map((tool) => tool.function.name),
    ["load_skill", "read_plans", "read_quit_summary", "read_history", "propose_reschedule"],
  );
});

test("标题可单独设置、停用再开启或恢复跟随全局默认，回复始终使用聊天模型", async (t) => {
  const { f, json, calls, tool } = await setup(t, (body) =>
    completion(body.model === "small" ? "周末游" : "正常回复", body),
  );
  const globalModel = { providerId: custom.providerId, model: "global-model" };
  await json("PUT", "/api/assistant/settings", globalModel);
  for (const patch of [
    { name, providerId: "missing", model: "unknown" },
    { name, providerId: "titles", model: "speech" },
    { name, providerId: "titles" },
    { name, ...custom, mode: "auto" },
    { name, mode: "on_demand" },
    { name: "read_plans", mode: "auto" },
    { name: "read_plans", ...custom },
  ])
    await json("PATCH", tools, patch, 400);
  await json("PATCH", tools, { name, ...custom });
  await json("PATCH", tools, { name, mode: "off" });
  assert.deepEqual((await tool()).binding, custom);
  const off = await json("POST", send, { ...chat, content });
  assert.equal(off.session.title, "您好");
  assert.equal(calls.length, 1);

  await json("PATCH", tools, { name, mode: "auto" });
  const response = await f.send(
    "POST",
    send,
    { ...chat, content },
    {
      Accept: "application/x-ndjson",
    },
  );
  const events = await Array.fromAsync(chatEvents(response));
  assert.deepEqual(events.slice(0, -1), [{ type: "delta", text: "正常回复" }]);
  const { result } = events.at(-1);
  assert.equal(result.session.title, "周末游");
  assert.equal(result.session.providerId, chat.providerId);
  assert.equal(result.session.model, chat.model);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].host, "titles.test");
  assert.equal(calls[2].body.model, custom.model);
  assert.equal(calls[2].body.tools, undefined);
  assert.deepEqual(JSON.parse(calls[2].body.messages[1].content), {
    question: content,
    answer: "正常回复",
  });
  const step = (
    await json("GET", sessions + "/" + result.session.id + "/trajectory")
  ).runs[0].records.at(-1);
  assert.equal(step.provider, custom.providerId);
  assert.equal(step.model, custom.model);

  await json("PATCH", tools, { name, providerId: "", model: "" });
  assert.equal((await tool()).binding, undefined);
  await json("POST", send, { ...chat, content });
  assert.equal(calls.length, 5);
  assert.equal(calls[3].body.model, chat.model);
  assert.equal(calls[4].host, "titles.test");
  assert.equal(calls[4].body.model, globalModel.model);
});

test("标题模型失败或返回空白时保留首句，长标题按字符截断，不影响聊天回复", async (t) => {
  const warnings = [];
  const { json, calls } = await setup(t, (body, index) => {
    if (index === 2)
      return new Response("No healthy replicas for test-key", {
        status: 503,
        headers: { "x-request-id": "title-503" },
      });
    if (index === 4) return completion("  ");
    if (index === 6) return completion("园🌳".repeat(20));
    return completion("已回复", body);
  }, undefined, ({level, message}) => {
    if (level === "warn") warnings.push(message);
  });
  for (const expected of ["您好", "您好", "园🌳".repeat(12)]) {
    const { session, assistantMessage } = await json("POST", send, {
      ...chat,
      content,
    });
    assert.equal(assistantMessage.content, "已回复");
    assert.equal(session.title, expected);
    const run = (await json("GET", sessions + "/" + session.id + "/trajectory"))
      .runs[0];
    assert.equal(run.state, "complete");
    const step = run.records.at(-1);
    assert.equal(step.kind, name);
    assert.equal(warnings.length, Math.min(calls.length / 2, 2));
    if (calls.length === 6) assert.equal(step.text, expected);
    else {
      assert.equal(step.state, "failed");
      const warning = warnings.at(-1);
      assert.match(warning, /chat\.title_failed/);
      assert.ok(warning.includes(session.id));
      assert.match(warning, calls.length === 2 ? /upstreamStatus\W+503\b/ : /upstreamStatus\W+200\b/);
      if (calls.length === 2) {
        assert.match(warning, /No healthy replicas/);
        assert.match(warning, /title-503/);
        assert.doesNotMatch(JSON.stringify(run), /No healthy replicas/);
      }
      assert.doesNotMatch(warning, /园林|已回复|test-key/);
      assert.match(
        step.error,
        calls.length === 2 ? /HTTP 503/ : /未返回有效文本/,
      );
    }
    assert.equal(
      (await json("GET", sessions + "/" + session.id)).session.title,
      expected,
    );
  }
  assert.equal(calls.length, 6);
});

test("标题模型被移除时保留原来的标题规则，不将首问改发给其他模型", async (t) => {
  const { json, calls } = await setup(t, (body) => completion("回答", body));
  await json("PATCH", tools, { name, ...custom });
  await json("DELETE", "/api/settings/llm-providers/" + custom.providerId);
  const result = await json("POST", send, { ...chat, content });
  assert.equal(result.session.title, "您好");
  assert.equal(calls.length, 1);
  assert.equal(result.assistantMessage.content, "回答");
  const step = (
    await json("GET", sessions + "/" + result.session.id + "/trajectory")
  ).runs[0].records.at(-1);
  assert.equal(step.state, "failed");
  assert.match(step.error, /供应商/);
});

test(
  "标题生成期间可收到回复，停止发送后不保存迟到的标题或消息",
  { timeout: 15000 },
  async (t) => {
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const { f, json } = await setup(t, async (body, index) => {
      if (index === 1) return completion("先看路线。", body);
      started.resolve();
      await finish.promise;
      return completion("周末游");
    });
    const requestId = "b".repeat(32);
    const response = await f.send(
      "POST",
      send,
      { ...chat, content, requestId },
      {
        Accept: "application/x-ndjson",
      },
    );
    const events = chatEvents(response);
    try {
      await started.promise;
      assert.deepEqual((await events.next()).value, {
        type: "delta",
        text: "先看路线。",
      });
      assert.equal(
        (await f.send("DELETE", send + "/" + requestId)).status,
        204,
      );
    } finally {
      finish.resolve();
    }
    assert.equal((await events.next()).value.code, "cancelled");
    assert.deepEqual(
      (await json("GET", sessions + "?space=chat")).sessions,
      [],
    );
  },
);

test("附件首问在工具和最终回复之后生成标题，实时轨迹与回放一致", async (t) => {
  const question = "这个是什么东西？";
  const answer = "这是四格计划附件功能的开发记录。";
  const { f, json, calls } = await setup(t, (body, index) => {
    if (index === 1) {
      const [{ path }] = JSON.parse(
        body.messages.at(-1).content.split("附件清单：")[1],
      );
      return completion("", body, [{ name: "read", args: { path } }]);
    }
    return completion(index === 2 ? answer : "四格计划附件功能开发记录", body);
  });
  const response = await f.send(
    "POST",
    send,
    {
      ...chat,
      content: question,
      requestId: "c".repeat(32),
      attachments: [
        { name: "粘贴文本.txt", text: "附件开发记录，未引用的私密内容" },
      ],
    },
    { Accept: "application/x-ndjson; trajectory=1" },
  );
  const events = await Array.fromAsync(chatEvents(response));
  const { session } = events.at(-1).result;
  assert.equal(calls.length, 3);
  assert.deepEqual(JSON.parse(calls[2].body.messages[1].content), {
    question,
    answer,
  });
  assert.doesNotMatch(JSON.stringify(calls[2].body), /私密内容/);
  const frames = events.filter((e) => e.record?.kind === name);
  assert.deepEqual(
    frames.map((e) => e.record.state),
    ["running", "complete"],
  );
  assert.ok(
    events.indexOf(frames[0]) > events.findLastIndex((e) => e.type === "delta"),
  );
  assert.equal(session.title, "四格计划附件功能开发记录");
  const page = await json("GET", sessions + "/" + session.id + "/trajectory");
  assert.deepEqual(page.runs[0].records.at(-1), frames[1].record);
});

test("压缩扩展只读，标题提示词独立保存、恢复默认，轨迹保留实际发送的提示词和参数", async (t) => {
  const { json, calls, tool } = await setup(t, (body, i) =>
    completion(i === 2 ? "标题" : "回答", body),
  );
  const original = (await tool()).extension;
  const summary = "compact_context";
  for (const patch of [
    { name: summary, mode: "off" },
    { name: summary, prompt: "x".repeat(4001) },
    { name, prompt: false },
    { name, prompt: "x", ...custom },
    { name: "read", prompt: "x" },
  ])
    await json("PATCH", tools, patch, 400);
  await json("PATCH", tools, { name: summary, prompt: "仅保留事实" }, 400);
  await json("PATCH", tools, { name: summary, ...custom }, 400);
  const instruction = "只输出对话主题。";
  await json("PATCH", tools, { name, prompt: instruction });
  assert.equal((await tool()).extension.prompt, instruction);
  const { session } = await json("POST", send, { ...chat, content });
  assert.equal(calls[1].body.messages[0].content, instruction);
  const { tools: items } = await json("PATCH", tools, { name, prompt: "" });
  assert.deepEqual((await tool()).extension, original);
  const compact = items.find((item) => item.name === summary);
  assert.equal(compact.binding, undefined);
  assert.deepEqual(compact.extension, {
    name: summary, defaults: {enabled: true, reserveTokens: 16_384, keepRecentTokens: 20_000},
  });
  const { runs } = await json(
    "GET",
    sessions + "/" + session.id + "/trajectory",
  );
  const step = runs[0].records.at(-1);
  assert.equal(step.instruction, instruction);
  assert.equal(step.options.max_tokens, calls[1].body.max_tokens);
  assert.equal(step.options.thinking, "disabled");
  assert.doesNotMatch(JSON.stringify(step), /test-key/);
});

test("自动压缩忽略旧设置并跟随聊天模型，失败保留对话，成功重试后记录完整轨迹", async (t) => {
  const prompt = "仅记录旧消息中的决定";
  let fail = true;
  const { f, json, calls } = await setup(t, (body) => {
    if (body.messages[0].content.startsWith("You are a context summarization assistant"))
      return fail
        ? new Response(null, { status: 503 })
        : completion("旧消息摘要", body);
    return completion("正常回答", body, [], {prompt_tokens: 60_000, completion_tokens: 8});
  }, 64_000);
  await json("PATCH", tools, { name, mode: "off" });
  await f.db.prepare("UPDATE settings SET value=json_patch(value, ?) WHERE key='chat_tool_modes'")
    .bind(JSON.stringify({summaryModel:custom,summaryPrompt:prompt})).run();
  const { session } = await json("POST", send, {
    ...chat,
    content: "第一条",
    includeContext: false,
  });
  const next = () =>
    json("POST", send, { sessionId: session.id, content: "继续" });
  await next();
  const trace = async () =>
    (await json("GET", sessions + "/" + session.id + "/trajectory")).runs
      .at(-1)
      .records.find((r) => r.kind === "compacted");
  assert.match((await trace()).error, /503/);
  fail = false;
  const result = await next();
  assert.equal(result.assistantMessage.content, "正常回答");
  const step = await trace();
  assert.equal(step.provider, chat.providerId);
  assert.equal(step.model, chat.model);
  assert.equal(step.text, "旧消息摘要");
  assert.match(step.instruction, /context summarization assistant/);
  assert.match(step.prompt, /## 关键决策/);
  assert.match(calls.at(-2).body.messages.at(-1).content, /CONTEXT CHECKPOINT COMPACTION/);
  assert.equal(step.compaction.retained, 0);
  assert.equal(step.compaction.batch, 4);
  assert.equal(step.options.max_tokens, 2048);
  const request = calls.at(-2);
  assert.equal(request.host, "chat.test");
  assert.equal(request.body.messages[0].content, step.instruction);
  assert.equal(request.body.messages[1].content, step.prompt);
  assert.match(step.prompt, /第一条/);
  assert.equal(calls.at(-1).host, "chat.test");
  assert.match(calls.at(-1).body.messages[0].content, /旧消息摘要/);
});

test("DSH 的摘要被供应商截断时沿用旧摘要和边界，不把半段摘要交给主回复", async (t) => {
  const { f, json, calls } = await setup(
    t,
    (body) => {
      if (body.messages[1]?.content.startsWith("<conversation>")) {
        return Response.json({
          choices: [
            { message: { content: "被截断的摘要" }, finish_reason: "length" },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25 },
        });
      }
      return completion("正常回答", body, [], {
        prompt_tokens: 60_000,
        completion_tokens: 8,
      });
    },
    64_000,
  );
  await json("PATCH", tools, { name, mode: "off" });
  const { session } = await json("POST", send, {
    ...chat,
    content: "待压缩的消息",
    includeContext: false,
  });
  await f.db
    .prepare("UPDATE ai_chat_sessions SET context_summary=? WHERE id=?")
    .bind("原有摘要", session.id)
    .run();
  const { assistantMessage } = await json("POST", send, {
    sessionId: session.id,
    content: "下一轮",
  });
  assert.equal(assistantMessage.usage.turn.totalTokens, 60_008 + 25);
  assert.equal(calls.length, 3);
  assert.match(
    calls[1].body.messages[1].content,
    /<previous-summary>\n原有摘要/,
  );
  assert.match(calls[2].body.messages[0].content, /原有摘要/);
  assert.doesNotMatch(JSON.stringify(calls[2].body), /被截断的摘要/);
  const saved = await f.db
    .prepare(
      "SELECT context_summary, compacted_through FROM ai_chat_sessions WHERE id=?",
    )
    .bind(session.id)
    .first();
  assert.deepEqual(saved, {
    context_summary: "原有摘要",
    compacted_through: "",
  });
});
