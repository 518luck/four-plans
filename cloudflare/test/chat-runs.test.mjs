import { PhotonImage } from "@cf-wasm/photon";
import { imageSize } from "image-size";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPersistPath, getDurableObjectUniqueKey } from "miniflare";
import { expandAssistantStream } from "@deepseek-ai/dsh-llm";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { queueItems, requestIdentity } from "../../shared/chatRuns.ts";
import { ChatHost, memoryKv } from "./node-worker.mjs";
import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { fixture, workerModules } from "./fixture.mjs";
import { chatEvents, completion, disableChatTitles } from "./chat-fixture.mjs";

const runs = "/api/chat/runs";
const sessions = "/api/chat/sessions";
const otherProvider = {
  id: "other",
  name: "另一个供应商",
  protocol: "openai",
  apiKey: "other-key",
  baseUrl: "https://other.local.test",
  defaultModel: "gpt-5.2",
};
const a = "a".repeat(32),
  b = "b".repeat(32);
const start = (id, sessionId) => ({
  requestId: id,
  sessionId,
  space: "chat",
  providerId: "fixture",
  model: "fixture-model",
  content: "问题" + id[0],
  includeContext: false,
});
async function json(f, method, path, body) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}
async function setup(
  t,
  {
    titles = false,
    extraBody,
    models,
    empty = false,
    resourcePersistencePath,
    handleStructuredLogs,
    respond,
    queryWorker,
  } = {},
) {
  let calls = 0;
  const gate = Promise.withResolvers();
  t.onTestFinished(() => gate.resolve());
  const f = await fixture(t, {
    resourcePersistencePath,
    handleStructuredLogs,
    ...(queryWorker
      ? {
          modules: [
            {
              type: "ESModule",
              path: join(import.meta.dirname, "query-worker.mjs"),
            },
            ...workerModules,
          ],
        }
      : {}),
    outboundService: async (req) => {
      calls++;
      const body = await req.json();
      if (respond) return respond(body, calls, req.headers);
      if (empty && calls === 1) return completion("", body);
      if (calls > 1) return completion("另一个对话", body);
      return new Response(
        new ReadableStream({
          async start(c) {
            const send = (text) => c.enqueue(new TextEncoder().encode(text));
            send('data: {"choices":[{"delta":{"content":"前半段"}}]}\n\n');
            await gate.promise;
            send(
              'data: {"choices":[{"delta":{"content":"后半段"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
            );
            c.close();
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await f.setup();
  if (!titles) await disableChatTitles(f);
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: "fixture",
    name: "测试",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: "fixture-model",
    models,
    extraBody,
  });
  return { f, release: gate.resolve, calls: () => calls };
}
// Inspect the same DSH projection used by the browser, including cold reads.
async function inbox(f, sessionId) {
  const method = "session/projections";
  const { result } = await json(f, "POST", "/api/chat/dsh/api/" + method, {
    type: "client-request",
    rpcId: crypto.randomUUID(),
    method,
    payload: { args: { request: { sessionId } } },
  });
  assert.equal(result.ok, true);
  return queueItems(result.value.values.inbox?.["next-turn"] ?? [], sessionId);
}
// Worker-only assertions wait on the business receipt, independent of the
// browser session/follow stream tested below.
async function waitRun(
  f,
  id,
  ready = (job) => !job.settling && job.state !== "running",
) {
  const until = Date.now() + 10000;
  while (true) {
    const response = await f.send("GET", runs + "/" + id);
    if (response.status === 200) {
      const job = await response.json();
      if (ready(job)) return job;
    } else assert.equal(response.status, 404);
    if (Date.now() > until) assert.fail("任务状态等待超时 " + id);
    await delay(20);
  }
}
function prefix(f, id) {
  return waitRun(f, id, (job) => job.reply === "前半段");
}
async function savedMessage(f, id) {
  const job = await waitRun(f, id);
  assert.equal(job.state, "complete");
  const history = await json(f, "GET", sessions + "/" + job.session.id);
  return history.messages.find((m) => m.id === id);
}

test("普通聊天忽略旧默认身份，指定、切换和取消角色只影响当前会话", async (t) => {
  let system;
  const { f } = await setup(t, {
    respond(body) {
      system = body.messages[0].content;
      return completion("收到", body);
    },
  });
  await f.db
    .prepare(
      "INSERT OR REPLACE INTO settings(key,value,updated_at) VALUES('mascot_chat_settings',?,?)",
    )
    .bind(
      JSON.stringify({ persona: "quit_coach", personality: "chatty" }),
      new Date().toISOString(),
    )
    .run();
  const send = async (key, sessionId, persona) => {
    const input = { ...start(key.repeat(32), sessionId), persona };
    const { session } = await json(f, "POST", runs, input);
    const result = await waitRun(f, input.requestId);
    assert.equal(result.state, "complete");
    const saved = await json(f, "GET", sessions + "/" + session.id);
    assert.equal(session.persona, saved.session.persona);
    return saved.session;
  };
  const neutral = /当前角色|戒烟监督者|通用助手|聊天性格|可爱鼓励者|励志监督者/;
  const first = await send("a");
  assert.equal(first.persona, "");
  assert.doesNotMatch(system, neutral);
  assert.equal((await send("b", first.id, "warm_cheer")).persona, "warm_cheer");
  assert.match(system, /可爱鼓励者/);
  assert.equal((await send("c")).persona, "");
  assert.doesNotMatch(system, neutral);
  assert.equal((await send("d", first.id)).persona, "warm_cheer");
  assert.match(system, /可爱鼓励者/);
  assert.equal((await send("e", first.id, "strict_coach")).persona, "strict_coach");
  assert.match(system, /励志监督者/);
  assert.doesNotMatch(system, /可爱鼓励者/);
  assert.equal((await send("f", first.id, "")).persona, "");
  assert.doesNotMatch(system, neutral);
  assert.equal((await send("1", first.id)).persona, "");
  assert.doesNotMatch(system, neutral);
});

test("后台聊天首轮和续聊的额外请求体都使用业务会话 ID", async (t) => {
  const requests = [];
  const { f } = await setup(t, {
    extraBody: { metadata: { tags: ["thread-${sessionId}"] } },
    respond(body) {
      requests.push(body.metadata);
      return completion("已记录", body);
    },
  });
  const { session } = await json(f, "POST", runs, start(a));
  assert.equal((await waitRun(f, a)).state, "complete");
  await json(f, "POST", runs, start(b, session.id));
  assert.equal((await waitRun(f, b)).state, "complete");
  const expected = { tags: ["thread-" + session.id] };
  assert.deepEqual(requests, [expected, expected]);
});

test(
  "后台生成先登记，允许并行聊天，同一请求只运行一次，旧回放接口已移除",
  { timeout: 15000 },
  async (t) => {
    const { f, release, calls } = await setup(t);
    const [job, duplicate] = await Promise.all(
      [0, 1].map(() => json(f, "POST", runs, start(a))),
    );
    assert.equal(job.session.id, duplicate.session.id);
    const sid = job.session.id;
    assert.equal(
      (await json(f, "GET", sessions + "?space=chat")).sessions[0].id,
      sid,
    );
    assert.equal((await json(f, "GET", runs))[0].state, "running");
    await prefix(f, a);
    assert.equal((await f.send("POST", runs, start(b, sid))).status, 409);
    assert.equal((await f.send("DELETE", sessions + "/" + sid)).status, 409);
    for (const body of [start(b, sid), start(a)]) {
      assert.equal((await f.send("POST", "/api/chat/send", body)).status, 409);
    }
    const other = await json(f, "POST", runs, start(b));
    assert.notEqual(other.session.id, sid);
    assert.equal((await waitRun(f, b)).state, "complete");
    assert.equal(
      (await f.send("GET", runs + "/" + a + "/stream?after=0")).status,
      404,
    );
    release();
    assert.equal((await savedMessage(f, a)).content, "前半段后半段");
    assert.equal((await json(f, "POST", runs, start(a))).state, "complete");
    assert.equal((await f.send("DELETE", runs + "/" + a)).status, 409);
    assert.equal(calls(), 2);
    const history = await json(f, "GET", sessions + "/" + sid);
    assert.equal(history.messages.length, 2);
    assert.equal(history.messages.at(-1).content, "前半段后半段");
    assert.equal((await f.send("POST", runs + "/" + a + "/seen")).status, 204);
    assert.deepEqual(
      (await json(f, "GET", runs)).map((r) => r.id),
      [b],
    );
    assert.equal((await f.send("DELETE", sessions + "/" + sid)).status, 204);
    assert.equal((await f.send("GET", runs + "/" + a)).status, 404);
  },
);
test(
  "生成时可编辑和移除排队消息，无订阅时仍按顺序逐轮读取上次回复",
  { timeout: 15000 },
  async (t) => {
    const gate = Promise.withResolvers();
    const first = Promise.withResolvers();
    const last = Promise.withResolvers();
    t.onTestFinished(() => gate.resolve());
    const inputs = [];
    const { f, events } = await recorded(t, {
      async respond(body, n) {
        inputs.push(body.messages.slice(1).map((m) => m.content));
        if (n === 1) first.resolve();
        if (n === 3) last.resolve();
        await gate.promise;
        return completion("回答" + n, body);
      },
    });
    const { session } = await json(f, "POST", runs, start(a));
    const queue = runs + "/queue/" + session.id;
    const c = "c".repeat(32);
    const d = "d".repeat(32);
    await first.promise;
    await json(f, "POST", queue, { requestId: d, content: "初稿" });
    await json(f, "PATCH", sessions + "/" + session.id, { model: "o3" });
    await json(f, "POST", queue, { requestId: c, content: "移除我" });
    await json(f, "POST", queue, { requestId: b, content: "第三问" });
    const pending = events(session.id).filter(
      (e) => e.type === "agent/inbox/spliced",
    );
    assert.deepEqual(
      pending.flatMap((e) => e.data.inserted.map(requestIdentity)),
      [a, d, c, b],
    );
    await json(f, "POST", queue + "/" + d, { content: "第二问" });
    assert.deepEqual(await json(f, "DELETE", queue + "/" + c), [
      { id: d, content: "第二问" },
      { id: b, content: "第三问" },
    ]);
    gate.resolve();
    await last.promise;
    await waitRun(f, b);
    const history = await json(f, "GET", sessions + "/" + session.id);
    const expected = ["问题a", "回答1", "第二问", "回答2", "第三问", "回答3"];
    assert.equal(history.messages[3].model, session.model);
    assert.equal(history.messages[5].model, "o3");
    assert.deepEqual(
      history.messages.map((m) => m.content),
      expected,
    );
    assert.deepEqual(
      inputs,
      [1, 3, 5].map((n) => expected.slice(0, n)),
    );
    assert.deepEqual(
      events(session.id)
        .filter((e) => e.type === "user/message")
        .map((e) => requestIdentity(e.data)),
      [a, d, b],
    );
    // Reopening the handle for each prompt logs a "resume" header.
    const log = events(session.id);
    assert.deepEqual(
      log.filter((e) => e.type === "turn/start").map((e) => e.data.turn),
      [1, 2, 3],
    );
    assert.deepEqual(
      log.filter((e) => e.type === "turn/end").map((e) => e.data.reason.kind),
      ["completed", "completed", "completed"],
    );
    assert.ok(
      !log.some(
        (e) => e.type === "request/header" && e.data.reason === "resume",
      ),
    );
    assert.equal((await f.send("GET", queue)).status, 404);
    assert.deepEqual(await inbox(f, session.id), []);
  },
);
test(
  "DSH 连续追问保留各自入队时的供应商、模型和思考强度，不覆盖会话最新选择",
  { timeout: 15000 },
  async (t) => {
    const gate = Promise.withResolvers();
    const entered = Promise.withResolvers();
    const second = Promise.withResolvers();
    t.onTestFinished(() => gate.resolve());
    t.onTestFinished(() => second.resolve());
    const keys = [];
    const selections = [];
    const { f, events } = await recorded(t, {
      async respond(body, n, headers) {
        keys.push(headers.get("authorization"));
        selections.push({
          model: body.model,
          reasoningEffort: body.reasoning_effort,
        });
        entered.resolve();
        await (n === 1 ? gate : second).promise;
        return completion("答" + n, body);
      },
    });
    await json(f, "PUT", "/api/settings/llm-providers", otherProvider);
    const first = { ...start(a), model: "gpt-5.4", reasoningEffort: "high" };
    const { session } = await json(f, "POST", runs, first);
    const queue = runs + "/queue/" + session.id;
    const c = "c".repeat(32);
    await entered.promise;
    assert.ok(events(session.id).some((e) => e.type === "request/context"));
    await json(f, "POST", queue, {
      requestId: b,
      content: "第二问",
      providerId: otherProvider.id,
      model: "gpt-5.2",
      reasoningEffort: "xhigh",
    });
    await json(f, "POST", queue, {
      requestId: c,
      content: "第三问",
      providerId: "fixture",
      model: "o3",
      reasoningEffort: "medium",
    });
    const latest = { providerId: otherProvider.id, model: "gpt-5.1" };
    await json(f, "PATCH", sessions + "/" + session.id, latest);
    gate.resolve();
    await waitRun(f, a);
    const following = await json(f, "GET", runs + "?session=" + session.id);
    assert.equal(following.id, b);
    assert.equal(following.session.providerId, latest.providerId);
    assert.equal(following.session.model, latest.model);
    const replay = await json(f, "POST", runs, first);
    assert.equal(
      (await f.send("POST", "/api/chat/send", start(b))).status,
      409,
    );
    second.resolve();
    assert.equal(replay.state, "complete");
    await waitRun(f, b);
    await waitRun(f, c);
    assert.deepEqual(keys, [
      "Bearer fixture-key",
      "Bearer other-key",
      "Bearer fixture-key",
    ]);
    assert.deepEqual(selections, [
      { model: "gpt-5.4", reasoningEffort: "high" },
      { model: "gpt-5.2", reasoningEffort: "xhigh" },
      { model: "o3", reasoningEffort: "medium" },
    ]);
    const history = await json(f, "GET", sessions + "/" + session.id);
    assert.equal(history.session.providerId, latest.providerId);
    assert.equal(history.session.model, latest.model);
    assert.deepEqual(
      history.messages
        .filter((m) => m.role === "assistant")
        .map((m) => m.model),
      ["gpt-5.4", "gpt-5.2", "o3"],
    );
    assert.deepEqual(
      history.messages.map((m) => m.content),
      ["问题a", "答1", "第二问", "答2", "第三问", "答3"],
    );
    assert.deepEqual(
      events(session.id)
        .filter((e) => e.type === "model/selection")
        .map(({ data }) => ({
          model: data.model,
          reasoningEffort: data.reasoningEffort,
        })),
      selections,
    );
  },
);

test(
  "DSH 作用域隔离并行会话的错误、下一轮与模型监听器",
  { timeout: 15000 },
  async (t) => {
    const started = Promise.withResolvers(),
      gate = Promise.withResolvers();
    t.onTestFinished(() => gate.resolve());
    const { f, events, calls } = await recorded(t, {
      async respond(body, n) {
        if (n === 1) {
          started.resolve();
          await gate.promise;
        }
        return completion(n === 2 ? "" : "正常回答" + n, body);
      },
    });
    const first = await json(f, "POST", runs, start(a));
    await started.promise;
    const c = "c".repeat(32);
    await json(f, "POST", runs + "/queue/" + first.session.id, {
      requestId: c,
      content: "继续第一场对话",
    });
    const second = await json(f, "POST", runs, start(b));
    assert.equal((await waitRun(f, b)).state, "failed");
    assert.equal((await json(f, "GET", runs + "/" + a)).state, "running");
    gate.resolve();
    assert.equal((await waitRun(f, c)).state, "complete");
    assert.equal(calls(), 3);
    const ends = (id) =>
      events(id)
        .filter((e) => e.type === "turn/end")
        .map((e) => e.data.reason.kind);
    assert.deepEqual(ends(first.session.id), ["completed", "completed"]);
    assert.deepEqual(ends(second.session.id), ["error"]);
    assert.deepEqual(
      (await json(f, "GET", sessions + "/" + first.session.id)).messages.map(
        (m) => m.content,
      ),
      ["问题a", "正常回答1", "继续第一场对话", "正常回答3"],
    );
  },
);

test(
  "D1 未提交时 DSH 停在当前轮，保留待发消息并允许手动继续",
  { timeout: 15000 },
  async (t) => {
    const errors = [];
    const { f, events, release, calls } = await recorded(t, {
      handleStructuredLogs({ level, message }) {
        if (level === "error") errors.push(message);
      },
    });
    const { session } = await json(f, "POST", runs, start(a));
    const queue = runs + "/queue/" + session.id;
    await prefix(f, a);
    await json(f, "POST", queue, { requestId: b, content: "第二问" });
    await f.db
      .prepare(
        "CREATE TRIGGER fail_reply BEFORE INSERT ON ai_chat_messages WHEN NEW.role='assistant' BEGIN SELECT RAISE(ABORT,'fixture'); END",
      )
      .run();
    release();
    await waitRun(f, a);
    assert.equal((await json(f, "GET", runs + "/" + a)).state, "failed");
    assert.equal(errors.length, 1);
    assert.match(errors[0], /api\.unexpected_error/);
    assert.ok(errors[0].includes(a) && errors[0].includes(session.id));
    assert.match(errors[0], /fixture/);
    assert.match(errors[0], /stack/);
    assert.doesNotMatch(errors[0], /问题a|前半段/);
    assert.equal(events(session.id).at(-1).data.reason.kind, "error");
    assert.equal(calls(), 1);
    assert.deepEqual(await inbox(f, session.id), [
      { id: b, content: "第二问" },
    ]);
    assert.equal(
      (await f.send("POST", runs, start("c".repeat(32), session.id))).status,
      409,
    );
    await f.db.prepare("DROP TRIGGER fail_reply").run();
    assert.equal((await json(f, "POST", queue + "/resume")).id, b);
    await waitRun(f, b);
    assert.equal(calls(), 2);
    const history = await json(f, "GET", sessions + "/" + session.id);
    assert.deepEqual(
      history.messages.map((m) => m.content),
      ["第二问", "另一个对话"],
    );
  },
);

test(
  "入队的供应商被移除时保留原队列，恢复供应商后继续且不重复发送",
  { timeout: 15000 },
  async (t) => {
    const { f, release, calls, events } = await recorded(t);
    const providers = "/api/settings/llm-providers";
    await json(f, "PUT", providers, otherProvider);
    const { session } = await json(f, "POST", runs, start(a));
    const queue = runs + "/queue/" + session.id;
    const c = "c".repeat(32);
    await prefix(f, a);
    await json(f, "POST", queue, {
      requestId: b,
      content: "第二问",
      providerId: otherProvider.id,
      model: otherProvider.defaultModel,
    });
    await json(f, "POST", queue, { requestId: c, content: "第三问" });
    await json(f, "DELETE", providers + "/" + otherProvider.id);
    release();
    assert.equal((await waitRun(f, a)).state, "complete");
    assert.equal(calls(), 1);
    assert.deepEqual(await inbox(f, session.id), [
      { id: b, content: "第二问" },
      { id: c, content: "第三问" },
    ]);
    assert.equal((await f.send("GET", runs + "/" + b)).status, 404);
    assert.equal(
      events(session.id).find((event) => event.type === "turn/end").data.reason
        .kind,
      "completed",
    );
    await json(f, "PUT", providers, otherProvider);
    assert.equal((await json(f, "POST", queue + "/resume")).id, b);
    await waitRun(f, b);
    await waitRun(f, c);
    assert.deepEqual(await inbox(f, session.id), []);
    assert.equal(calls(), 3);
    assert.deepEqual(
      events(session.id)
        .filter((e) => e.type === "user/message")
        .map((e) => requestIdentity(e.data)),
      [a, b, c],
    );
  },
);

test("手动恢复附件前检查可用工具，未通过时保留队首且可以编辑、继续发送", async (t) => {
  const { f, release, calls } = await setup(t);
  const { session } = await json(f, "POST", runs, start(a));
  const queue = runs + "/queue/" + session.id;
  await prefix(f, a);
  const attachments = [{ name: "笔记.txt", text: "会议记录" }];
  const pending = await json(f, "POST", queue, {
    requestId: b,
    content: "读一下笔记",
    attachments,
  });
  assert.equal((await f.send("DELETE", runs + "/" + a)).status, 204);
  release();
  await waitRun(f, a);
  for (const name of ["read", "grep"])
    await json(f, "PATCH", "/api/chat/tools", { name, mode: "off" });
  const rejected = await f.send("POST", queue + "/resume");
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /读取附件/);
  assert.equal((await f.send("GET", runs + "/" + b)).status, 404);
  assert.deepEqual(await inbox(f, session.id), pending);
  await json(f, "POST", queue + "/" + b, { content: "总结笔记" });
  await json(f, "PATCH", "/api/chat/tools", {
    name: "read",
    mode: "on_demand",
  });
  assert.equal((await json(f, "POST", queue + "/resume")).id, b);
  assert.equal((await waitRun(f, b)).state, "complete");
  assert.equal(calls(), 2);
  assert.deepEqual(await inbox(f, session.id), []);
});

test(
  "收到首轮回执后立即追加消息，工具初始化不会让追问抢先执行",
  { timeout: 15000 },
  async (t) => {
    const gate = Promise.withResolvers();
    t.onTestFinished(() => gate.resolve());
    const prompts = [];
    const { f } = await setup(t, {
      async respond(body) {
        if (body.method) {
          if (body.method === "notifications/initialized")
            return new Response(null, { status: 202 });
          await gate.promise;
          const result =
            body.method === "initialize"
              ? {
                  protocolVersion: "2025-11-25",
                  serverInfo: { name: "fixture", version: "1" },
                  capabilities: { tools: {} },
                }
              : { tools: [] };
          return Response.json({ jsonrpc: "2.0", id: body.id, result });
        }
        prompts.push(body.messages.at(-1).content);
        return completion("回答", body);
      },
    });
    await json(f, "PUT", "/api/settings/mcp", {
      mcpServers: {
        fixture: {
          url: "https://other.local.test/mcp",
          allowedTools: ["lookup"],
        },
      },
    });
    const { session } = await json(f, "POST", runs, start(a));
    await json(f, "POST", runs + "/queue/" + session.id, {
      requestId: b,
      content: "第二问",
    });
    assert.deepEqual(prompts, []);
    gate.resolve();
    assert.equal((await waitRun(f, a)).state, "complete");
    assert.equal((await waitRun(f, b)).state, "complete");
    assert.deepEqual(prompts, ["问题a", "第二问"]);
  },
);

test(
  "停止生成和模型失败均暂停队列，手动继续只发送剩余消息",
  { timeout: 15000 },
  async (t) => {
    const entered = Promise.withResolvers();
    const gate = Promise.withResolvers();
    t.onTestFinished(() => gate.resolve());
    const { f, calls } = await setup(t, {
      async respond(body, n) {
        entered.resolve();
        await gate.promise;
        return completion(n === 2 ? "" : "完成", body);
      },
    });
    const { session } = await json(f, "POST", runs, start(a));
    const queue = runs + "/queue/" + session.id;
    const c = "c".repeat(32);
    await entered.promise;
    await json(f, "POST", queue, { requestId: b, content: "第二问" });
    await json(f, "POST", queue, { requestId: c, content: "第三问" });
    assert.equal((await f.send("DELETE", runs + "/" + a)).status, 204);
    gate.resolve();
    await waitRun(f, a);
    assert.equal((await json(f, "GET", runs + "/" + a)).state, "interrupted");
    await f.now("2026-10-13T01:02:00Z");
    assert.deepEqual(await inbox(f, session.id), [
      { id: b, content: "第二问" },
      { id: c, content: "第三问" },
    ]);
    assert.equal((await json(f, "POST", queue + "/resume")).id, b);
    await waitRun(f, b);
    assert.equal((await json(f, "GET", runs + "/" + b)).state, "failed");
    assert.deepEqual(await inbox(f, session.id), [
      { id: c, content: "第三问" },
    ]);
    assert.equal((await json(f, "POST", queue + "/resume")).id, c);
    await waitRun(f, c);
    const history = await json(f, "GET", sessions + "/" + session.id);
    assert.deepEqual(
      history.messages.map((m) => m.content),
      ["第三问", "完成"],
    );
    assert.equal(calls(), 3);
  },
);
test(
  "多云按北京日期互斥，流式发送持有会话直到生成结束",
  { timeout: 15000 },
  async (t) => {
    const { f, release, calls } = await setup(t);
    const path = "/api/chat/send";
    const send = (id) => ({ ...start(id), space: "mascot" });
    const response = await f.send("POST", path, send(a), {
      Accept: "application/x-ndjson",
    });
    const events = chatEvents(response);
    try {
      assert.equal((await events.next()).value.text, "前半段");
      const blocked = await f.send("POST", path, send(b));
      assert.equal(blocked.status, 409);
      assert.equal((await blocked.json()).code, "run_active");
      assert.equal(calls(), 1);
    } finally {
      release();
    }
    const done = (await Array.fromAsync(events)).at(-1);
    assert.equal(done.type, "done");
    const next = await json(f, "POST", path, send(b));
    assert.equal(next.session.id, done.result.session.id);
    assert.equal((await f.send("GET", runs + "/" + a)).status, 404);
    assert.equal((await f.send("POST", runs, start(a))).status, 409);
    assert.equal(calls(), 2);
  },
);

test(
  "停止保留部分文本，迟到内容不写入正式消息，重复停止不影响下一轮",
  { timeout: 15000 },
  async (t) => {
    const { f, release } = await setup(t);
    const { session } = await json(f, "POST", runs, start(a));
    await prefix(f, a);
    assert.equal((await f.send("DELETE", runs + "/" + a)).status, 204);
    release();
    await waitRun(f, a);
    const stopped = await json(f, "GET", runs + "?session=" + session.id);
    assert.equal(stopped.state, "interrupted");
    assert.equal(stopped.reply, "前半段");
    assert.equal(
      (await json(f, "GET", sessions + "/" + session.id)).messages.length,
      0,
    );
    await json(f, "POST", runs, start(b, session.id));
    assert.equal((await f.send("DELETE", runs + "/" + a)).status, 204);
    await waitRun(f, b);
    assert.equal(
      (await json(f, "GET", sessions + "/" + session.id)).messages.at(-1).id,
      b,
    );
    assert.deepEqual(
      (await json(f, "GET", runs)).map((r) => r.id),
      [b],
    );
    const latest = await json(f, "GET", runs + "?session=" + session.id);
    assert.equal(latest.prior[0].reply, "前半段");
    await f.send("POST", runs + "/" + a + "/seen");
    assert.deepEqual(
      (await json(f, "GET", runs)).map((r) => r.id),
      [b],
    );
  },
);
test(
  "未登录禁止访问，校验失败释放占用；重启保留已接收的部分内容并避免再次执行",
  { timeout: 15000 },
  async (t) => {
    const { f, release, calls } = await setup(t);
    for (const url of [runs, runs + "/" + a, runs + "/" + a + "/stream"])
      assert.equal(
        (await f.mf.dispatchFetch("https://local.test" + url)).status,
        401,
      );
    assert.equal(
      (await f.send("POST", runs, { ...start(a), model: "" })).status,
      400,
    );
    const job = await json(f, "POST", runs, start(a));
    await prefix(f, a);
    const second = await json(f, "POST", runs, start(b));
    await waitRun(f, b);
    // Seed both recovery windows: a pre-commit checkpoint and a committed D1 reply.
    const store = new DatabaseSync(":memory:");
    t.onTestFinished(() => store.close());
    let startup;
    const ctx = {
      storage: {
        kv: memoryKv(),
        transactionSync: (fn) => fn(),
        sql: {
          exec(query, ...args) {
            if (query.startsWith("CREATE")) return store.exec(query);
            const result = store.prepare(query).all(...args);
            return { toArray: () => result };
          },
        },
      },
      blockConcurrencyWhile(fn) {
        startup = fn();
      },
    };
    const env = { DB: f.db };
    store.exec(
      "CREATE TABLE runs(id TEXT PRIMARY KEY,session TEXT,state TEXT,info TEXT,partial TEXT,unread INTEGER)",
    );
    for (const info of [job, second]) {
      store
        .prepare("INSERT INTO runs VALUES (?,?,?,?,?,0)")
        .run(
          info.id,
          info.session.id,
          "running",
          JSON.stringify(info),
          JSON.stringify({ content: "问题", reply: "前半段" }),
        );
    }
    const recovered = new ChatHost(ctx, env);
    await startup;
    const get = async (id) =>
      (
        await recovered.fetch(
          new Request("https://local.test" + runs + "/" + id),
        )
      ).json();
    assert.equal((await get(b)).state, "complete");
    assert.equal(ctx.storage.kv.get("chat:draft:" + b), undefined);
    assert.equal(
      ctx.storage.kv.get("chat:last:" + second.session.id).unread,
      true,
    );
    const again = new ChatHost(ctx, env);
    assert.equal(again.receipts.latest(job.session.id).state, "interrupted");
    const halted = await get(a);
    again.receipts.remove(job.session.id);
    assert.equal(ctx.storage.kv.get("chat:draft:" + a), undefined);
    assert.deepEqual(
      store
        .prepare("SELECT id FROM runs")
        .all()
        .map((row) => row.id),
      [b],
    );
    assert.equal(
      new ChatHost(ctx, env).receipts.latest(job.session.id),
      undefined,
    );
    release();
    assert.equal(halted.state, "interrupted");
    assert.equal(halted.reply, "前半段");
    assert.equal(halted.error, "后台任务中断，生成未完成");
    assert.equal(
      (await json(f, "POST", runs, start(a))).session.id,
      job.session.id,
    );
    assert.equal(calls(), 2);
  },
);
// workerd uses its own clock. The long run covers two 70s cleanup cycles
// without slowing down the default suite.
const idleMs = process.env.TEST_CHAT_IDLE === "1" ? 150_000 : 0;
test(
  "沙盒后台生成时可另聊，断开后回放工具进度，完成的文件可下载并通过历史重新打开",
  { timeout: 15000 + idleMs },
  async (t) => {
    const entered = Promise.withResolvers(),
      release = Promise.withResolvers();
    let model = 0,
      invocations = 0;
    t.onTestFinished(() => release.resolve());
    const f = await fixture(t, {
      serviceBindings: {
        SKILL_SANDBOX: async () => {
          invocations++;
          entered.resolve();
          await release.promise;
          return Response.json({ files: [btoa("content")], log: ["ok"] });
        },
      },
      outboundService: async (req) => {
        const body = await req.json();
        return completion(
          "已交付",
          body,
          model++ === 0
            ? [
                {
                  name: "run_skill",
                  args: {
                    files: [{ name: "test.txt", content: "content" }],
                    outputs: ["test.txt"],
                  },
                },
              ]
            : [],
        );
      },
    });
    await f.setup();
    await disableChatTitles(f);
    await json(f, "PUT", "/api/settings/llm-providers", {
      id: "fixture",
      name: "测试",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl: "https://chat.local.test",
      defaultModel: "fixture-model",
      models: [
        { id: "fixture-model", contextWindow: 128000, maxOutputTokens: 65536 },
      ],
    });
    const job = await json(f, "POST", runs, start(a));
    await entered.promise;
    const snapshot = await json(f, "GET", runs + "/" + a + "?trace=1");
    assert.equal(
      snapshot.trace.records.find((r) => r.toolName === "run_skill").state,
      "running",
    );
    await json(f, "POST", runs, start(b));
    await waitRun(f, b);
    if (idleMs) await delay(idleMs);
    assert.equal((await json(f, "GET", runs + "/" + a)).state, "running");
    release.resolve();
    assert.equal((await waitRun(f, a)).state, "complete");
    const detail = await json(f, "GET", sessions + "/" + job.session.id);
    assert.equal(detail.messages.at(-1).toolCalls[0].state, "complete");
    const path = "/api/chat/artifacts/" + a + "/test.txt";
    assert.ok(detail.messages.at(-1).content.includes(path));
    assert.equal(await (await f.send("GET", path)).text(), "content");
    assert.equal(invocations, 1);
  },
);

test(
  "回执丢失后修改会话，接回正在生成的原任务不回滚模型和个人上下文",
  { timeout: 15000 },
  async (t) => {
    const gate = Promise.withResolvers();
    const { f, calls } = await setup(t, {
      async respond(body) {
        await gate.promise;
        return completion("原任务完成", body);
      },
    });
    await json(f, "PUT", "/api/settings/llm-providers", {
      id: "second",
      name: "另一个供应商",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl: "https://other.local.test",
      defaultModel: "other-model",
    });
    const original = { ...start(a), includeContext: true };
    const { session } = await json(f, "POST", runs, original);
    const path = sessions + "/" + session.id;
    const changes = {
      providerId: "second",
      model: "other-model",
      includeContext: false,
    };
    try {
      await json(f, "PATCH", path, changes);
      const duplicate = await json(f, "POST", runs, {
        ...original,
        ...changes,
      });
      assert.equal(duplicate.session.id, session.id);
    } finally {
      gate.resolve();
    }
    await waitRun(f, a);
    const loaded = await json(f, "GET", path);
    assert.equal(calls(), 1);
    assert.equal(loaded.messages.at(-1).model, original.model);
    for (const [key, value] of Object.entries(changes))
      assert.equal(loaded.session[key], value);
  },
);

test("首轮临时标题可直接打开，生成结果尊重手动改名", async (t) => {
  const { f, release } = await setup(t, { titles: true });
  const first = await json(f, "POST", runs, start(a));
  await prefix(f, a);
  assert.equal(first.session.title, "问题a");
  await json(f, "PATCH", sessions + "/" + first.session.id, {
    title: "自定义",
  });
  release();
  await waitRun(f, a);
  assert.equal(
    (await json(f, "GET", sessions + "/" + first.session.id)).session.title,
    "自定义",
  );
  const second = await json(f, "POST", runs, start(b));
  await waitRun(f, b);
  assert.equal(
    (await json(f, "GET", sessions + "/" + second.session.id)).session.title,
    "另一个对话",
  );
});
test("首轮模型失败后重新打开仍可重试，同一 ID 不自动重跑", async (t) => {
  const { f, calls } = await setup(t, { empty: true });
  const first = await json(f, "POST", runs, start(a));
  await waitRun(f, a);
  const progress = await json(f, "GET", runs + "?session=" + first.session.id);
  assert.equal(progress.state, "failed");
  assert.equal(progress.content, "问题a");
  assert.ok(progress.error);
  assert.equal((await json(f, "POST", runs, start(a))).state, "failed");
  assert.equal(calls(), 1);
  await json(f, "POST", runs, start(b, first.session.id));
  await waitRun(f, b);
  assert.equal(
    (await json(f, "GET", sessions + "/" + first.session.id)).messages.length,
    2,
  );
});

async function recorded(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "four-plans-sessions-"));
  try {
    const setupResult = await setup(t, {
      ...options,
      resourcePersistencePath: dir,
    });
    const ns = await setupResult.f.mf.getDurableObjectNamespace("CHAT_RUNS");
    const id = ns.idFromName("user:1").toString();
    const file = join(
      getPersistPath("do", dir, dir),
      getDurableObjectUniqueKey("ChatRuns", ""),
      id + ".sqlite",
    );
    function query(sql, ...args) {
      const store = new DatabaseSync(file, { readOnly: true });
      try {
        return store.prepare(sql).all(...args);
      } finally {
        store.close();
      }
    }
    return {
      ...setupResult,
      query,
      events: (sid) =>
        query("SELECT body FROM dsh_events WHERE id=? ORDER BY seq", sid).map(
          (row) => JSON.parse(row.body),
        ),
      sessions: (sid) => query("SELECT * FROM dsh_sessions WHERE id=?", sid),
    };
  } finally {
    t.onTestFinished(() => rm(dir, { recursive: true, force: true }));
  }
}

test("新账户不建 runs 表，成功回复只用 D1 重试，重启后未读和旧回执互不覆盖", async (t) => {
  const { f, query, calls, release } = await recorded(t, { queryWorker: true });
  const { session } = await json(f, "POST", runs, start(a));
  release();
  await waitRun(f, a);
  await json(f, "POST", runs, start(b, session.id));
  await waitRun(f, b);
  assert.deepEqual(
    query("SELECT name FROM sqlite_schema WHERE name='runs'"),
    [],
  );
  await f.now("2026-10-13T01:03:00Z");
  const ns = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
  const keys = await ns
    .get(ns.idFromName("user:1"))
    .fetch("https://local.test/receipt-keys");
  assert.deepEqual(await keys.json(), ["chat:last:" + session.id]);
  const replay = await json(f, "POST", runs, start(a));
  assert.equal(replay.session.id, session.id);
  assert.equal(replay.state, "complete");
  assert.equal(replay.unread, false);
  assert.equal((await f.send("POST", runs + "/" + a + "/seen")).status, 204);
  assert.deepEqual(
    (await json(f, "GET", runs)).map((item) => item.id),
    [b],
  );
  assert.equal((await f.send("POST", runs + "/" + b + "/seen")).status, 204);
  assert.deepEqual(await json(f, "GET", runs), []);
  assert.equal(
    (await json(f, "GET", sessions + "/" + session.id)).messages.length,
    4,
  );
  assert.equal(calls(), 2);
});

test("DSH 逐段回放、同一请求幂等、跨轮恢复及删除", async (t) => {
  const run = await recorded(t);
  const { f, release } = run;
  const job = await json(f, "POST", runs, start(a));
  const sid = job.session.id;
  release();
  await waitRun(f, a);
  const events = run.events(sid);
  assert.deepEqual(
    events.map((e) => e.type),
    [
      "model/selection",
      "agent/inbox/spliced",
      "turn/start",
      "agent/inbox/spliced",
      "step/start",
      "system/message",
      "user/message",
      "request/header",
      "request/context",
      "session/title",
      "assistant/message",
      "step/end",
      "turn/end",
    ],
  );
  assert.deepEqual(events[0].data, {
    provider: "fixture",
    model: "fixture-model",
  });
  assert.equal(events[6].data.source.rpcId, a);
  assert.equal(events[6].data.content[0].text, "问题a");
  assert.equal(events[7].data.reason, "initial");
  assert.equal(events[9].data.title, "问题a");
  const reply = events[10].data;
  assert.equal(reply.message.content[0].text, "前半段后半段");
  const chunks = expandAssistantStream(reply.stream).map((e) => e.chunk);
  assert.deepEqual(
    chunks.filter((c) => c.type === "text-delta").map((c) => c.text),
    ["前半段", "后半段"],
  );
  assert.equal(chunks.at(-1).reason.kind, "stop");
  assert.equal(events.at(-1).data.reason.kind, "completed");
  await json(f, "POST", runs, start(a));
  await json(f, "POST", runs, start(b, sid));
  await waitRun(f, b);
  const both = run.events(sid);
  assert.deepEqual(
    both.filter((e) => e.type === "turn/start").map((e) => e.data.turn),
    [1, 2],
  );
  assert.deepEqual(
    both.filter((e) => e.type === "request/header").map((e) => e.data.reason),
    ["initial", "resume"],
  );
  assert.equal(both.filter((e) => e.type === "model/selection").length, 1);
  assert.equal(run.calls(), 2);
  assert.equal((await f.send("DELETE", sessions + "/" + sid)).status, 204);
  assert.deepEqual(run.sessions(sid), []);
  assert.deepEqual(run.events(sid), []);
});

test("DSH 同一轮工具调用、公开思考、用量和最终回复可回放，按步骤配对重复 ID", async (t) => {
  const run = await recorded(t, {
    respond: (body, call) => {
      if (call === 3)
        return completion("查好了", body, [], {
          prompt_tokens: 100,
          completion_tokens: 20,
          total_tokens: 120,
        });
      const name = call === 1 ? "read_plans" : "read_quit_summary";
      const delta = {
        reasoning_content: "检查" + call,
        tool_calls: [
          {
            index: 0,
            id: "call_0",
            type: "function",
            function: { name, arguments: "{}" },
          },
        ],
      };
      return new Response(
        "data: " +
          JSON.stringify({
            model: body.model,
            choices: [{ index: 0, delta, finish_reason: "tool_calls" }],
          }) +
          "\n\ndata: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  const { session } = await json(run.f, "POST", runs, {
    ...start(a),
    includeContext: true,
  });
  await waitRun(run.f, a);
  const events = run.events(session.id);
  assert.equal(run.calls(), 3);
  assert.deepEqual(
    events.filter((e) => e.type === "turn/start").map((e) => e.data.turn),
    [1],
  );
  const replies = events.filter((e) => e.type === "assistant/message");
  assert.deepEqual(
    replies.map((e) => e.data.step),
    [1, 2, 3],
  );
  assert.equal(replies[0].data.message.content[0].text, "检查1");
  assert.equal(replies[2].data.message.content[0].text, "查好了");
  assert.equal(replies[2].data.usage.totalTokens, 120);
  const tools = events.filter((e) => e.type === "tool/call");
  assert.deepEqual(
    tools.map((e) => e.data.name),
    ["read_plans", "read_quit_summary"],
  );
  const results = events.filter((e) => e.type === "tool/result");
  assert.equal(results.length, 2);
  for (const [i, event] of results.entries()) {
    assert.deepEqual(event.sourceEventSeqs, [tools[i].seq]);
    assert.equal(event.data.step, i + 1);
    assert.equal(event.data.message.toolCallId, tools[i].data.callId);
    assert.equal(event.data.message.isError, false);
  }
  assert.doesNotMatch(JSON.stringify(events), /fixture-key|thinkingSignature/);
  assert.equal(events.at(-1).data.reason.kind, "completed");
});

test("DSH 在工具执行后溢出时只重试当前步骤，保留结果并提交压缩边界", async (t) => {
  const requests = [];
  const run = await recorded(t, {
    respond(body, call) {
      requests.push(body);
      if (call === 1) return completion("已记住", body);
      if (call === 2) return completion("", body, ["read_plans"]);
      if (call === 3)
        return Response.json(
          {
            error: {
              code: "context_length_exceeded",
              message: "private-overflow",
            },
          },
          { status: 400 },
        );
      if (call === 4) return completion("压缩后的约定", body);
      return completion("查询完成", body);
    },
  });
  const { session } = await json(run.f, "POST", runs, {
    ...start(a),
    content: "之前的约定".repeat(160),
  });
  const previous = (await savedMessage(run.f, a)).id;
  const input = { ...start(b, session.id), includeContext: true };
  await json(run.f, "POST", runs, input);
  assert.equal((await savedMessage(run.f, b)).content, "查询完成");
  assert.equal(requests.length, 5);
  assert.match(
    requests[3].messages[0].content,
    /context summarization assistant/,
  );
  assert.match(requests[4].messages[0].content, /压缩后的约定/);
  assert.deepEqual(
    requests[4].messages.slice(-3),
    requests[2].messages.slice(-3),
  );
  assert.deepEqual(
    requests[4].messages.slice(-3).map((m) => m.role),
    ["user", "assistant", "tool"],
  );
  const events = run.events(session.id);
  const select = (type) => events.filter((e) => e.type === type);
  assert.equal(select("user/message").length, 2);
  assert.equal(select("tool/call").length, 1);
  assert.equal(select("tool/result").length, 1);
  assert.deepEqual(
    select("assistant/attempt").map((e) => e.data.step),
    [2],
  );
  assert.deepEqual(
    select("step/start").map((e) => e.data.step),
    [1, 1, 2],
  );
  assert.equal(events.at(-1).data.reason.kind, "completed");
  assert.doesNotMatch(JSON.stringify(events), /private-overflow/);
  assert.deepEqual(
    await run.f.db
      .prepare(
        "SELECT compacted_through,context_summary FROM ai_chat_sessions WHERE id=?",
      )
      .bind(session.id)
      .first(),
    { compacted_through: previous, context_summary: "压缩后的约定" },
  );
  assert.equal((await json(run.f, "POST", runs, input)).state, "complete");
  assert.equal(run.calls(), 5);
});

test("DSH 工具被拒绝后仍在原步骤重试，只记录一次用户输入和成功回复", async (t) => {
  const run = await recorded(t, {
    respond: (body, call) => {
      if (call === 1)
        return Response.json(
          { error: { message: "Tool calling is not supported" } },
          { status: 400 },
        );
      return new Response(
        'data: {"choices":[{"delta":{"reasoning_content":"公开思考"}}]}\n\ndata: {"choices":[{"delta":{"content":"回答"}}]}\n\ndata: [DONE]\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  const { session } = await json(run.f, "POST", runs, {
    ...start(a),
    includeContext: true,
  });
  await waitRun(run.f, a);
  const events = run.events(session.id);
  assert.equal(run.calls(), 2);
  const select = (type) => events.filter((e) => e.type === type);
  assert.equal(select("user/message").length, 1);
  assert.equal(select("step/start").length, 1);
  assert.equal(select("assistant/attempt").length, 1);
  assert.equal(select("assistant/message").length, 1);
  assert.deepEqual(
    select("request/header").map((e) => e.data.reason),
    ["initial", "change"],
  );
  assert.ok(select("request/header")[0].data.header.tools.length > 0);
  assert.equal(select("request/header")[1].data.header.tools, undefined);
  assert.deepEqual(select("assistant/message")[0].data.message.content, [
    { type: "reasoning", text: "公开思考" },
    { type: "text", text: "回答" },
  ]);
  assert.equal(events.at(-1).data.reason.kind, "completed");
});

test("DSH 模型请求临时失败后在原步骤自动重试，保留已完成工具且不重复提问", async (t) => {
  const requests = [];
  const run = await recorded(t, {
    respond(body, call) {
      requests.push(body);
      if (call === 1) return completion("", body, ["read_plans"]);
      if (call === 2)
        return new Response("temporarily unavailable", { status: 503 });
      return completion("重试完成", body);
    },
  });
  const { f } = run;
  const { session } = await json(f, "POST", runs, {
    ...start(a),
    includeContext: true,
  });
  const job = await waitRun(f, a);
  assert.equal(job.state, "complete");
  assert.equal(requests.length, 3);
  assert.equal(requests[1].messages.at(-1).role, "tool");
  assert.deepEqual(
    requests[2].messages.slice(-1),
    requests[1].messages.slice(-1),
  );
  const events = run.events(session.id);
  const select = (type) => events.filter((e) => e.type === type);
  assert.equal(select("user/message").length, 1);
  assert.equal(select("tool/call").length, 1);
  assert.equal(select("tool/result").length, 1);
  assert.deepEqual(
    select("assistant/attempt").map((e) => e.data.step),
    [2],
  );
  assert.equal(select("assistant/message").length, 2);
  assert.equal(select("assistant/message").at(-1).data.step, 2);
  assert.equal(
    select("assistant/message").at(-1).data.message.content[0].text,
    "重试完成",
  );
  assert.deepEqual(
    select("llm/retry").map((e) => ({
      step: e.data.step,
      retry: e.data.retry,
      mode: e.data.mode,
      code: e.data.failure.code,
    })),
    [{ step: 2, retry: 1, mode: "normal", code: "SERVER" }],
  );
  assert.equal(select("llm/retry-started").length, 1);
  assert.equal(events.at(-1).data.reason.kind, "completed");
  assert.equal(
    (await json(f, "GET", sessions + "/" + session.id)).messages.at(-1)
      .content,
    "重试完成",
  );
});

test("DSH 后台对话在断流后重试已输出的步骤，只提交成功回复", async (t) => {
  const run = await recorded(t, {
    respond(body, call) {
      if (call === 1)
        return new Response(
          'data: {"choices":[{"delta":{"content":"前半段"}}]}\n\ndata: {"error":{"message":"Network connection lost"}}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        );
      return completion("重试后的回复", {
        stream: true,
        model: body.model,
      });
    },
  });
  const { f } = run;
  const { session } = await json(f, "POST", runs, start(a));
  const job = await waitRun(f, a);
  assert.equal(job.state, "complete");
  assert.equal(run.calls(), 2);
  const events = run.events(session.id);
  const select = (type) => events.filter((e) => e.type === type);
  assert.equal(select("user/message").length, 1);
  assert.equal(select("assistant/attempt").length, 1);
  assert.equal(select("assistant/message").length, 1);
  assert.equal(
    select("assistant/message")[0].data.message.content[0].text,
    "重试后的回复",
  );
  assert.deepEqual(
    select("llm/retry").map((e) => e.data.failure.code),
    ["TRANSPORT"],
  );
  assert.equal(select("llm/retry-started").length, 1);
  assert.deepEqual(
    (await json(f, "GET", sessions + "/" + session.id)).messages.map((m) => [
      m.role,
      m.content,
    ]),
    [
      ["user", "问题a"],
      ["assistant", "重试后的回复"],
    ],
  );
});

test("DSH 主动停止只保留收到的前缀，标记中断且不重放迟到内容", async (t) => {
  const run = await recorded(t);
  const { f } = run;
  const { session } = await json(f, "POST", runs, start(a));
  await prefix(f, a);
  assert.equal((await f.send("DELETE", runs + "/" + a)).status, 204);
  run.release();
  await waitRun(f, a);
  const events = run.events(session.id);
  const partial = events.find((e) => e.type === "assistant/message");
  assert.equal(partial?.data.interrupted, true);
  assert.equal(partial.data.message.content[0].text, "前半段");
  assert.doesNotMatch(JSON.stringify(events), /后半段/);
  assert.deepEqual(events.at(-1).data.reason, {
    kind: "aborted",
    reason: { kind: "user" },
  });
  assert.equal(
    (await json(f, "GET", sessions + "/" + session.id)).messages.length,
    0,
  );
});

test("DSH 工具参数和返回内容脱敏，失败结果关联原调用", async (t) => {
  const run = await recorded(t, {
    respond: (body, call) =>
      call === 1
        ? completion("", body, [
            {
              name: "nonexistent",
              args: { api_key: "test-secret-do-not-log" },
            },
          ])
        : completion("工具失败", body),
  });
  const { session } = await json(run.f, "POST", runs, {
    ...start(a),
    includeContext: true,
  });
  await waitRun(run.f, a);
  const events = run.events(session.id);
  const call = events.find((e) => e.type === "tool/call");
  assert.equal(JSON.parse(call.data.arguments).api_key, "[已隐藏]");
  const result = events.find((e) => e.type === "tool/result");
  assert.equal(result.data.message.isError, true);
  assert.deepEqual(result.sourceEventSeqs, [call.seq]);
  assert.doesNotMatch(JSON.stringify(events), /test-secret-do-not-log/);
});

test("DSH 无回复失败只保存尝试和错误，下一轮仍能恢复", async (t) => {
  const run = await recorded(t, { empty: true });
  const { session } = await json(run.f, "POST", runs, start(a));
  await waitRun(run.f, a);
  const events = run.events(session.id);
  assert.equal(events.filter((e) => e.type === "assistant/attempt").length, 1);
  assert.equal(
    events.some((e) => e.type === "assistant/message"),
    false,
  );
  assert.equal(events.at(-1).data.reason.kind, "error");
  assert.equal(events.at(-1).data.reason.error.code, "ai_empty");
  await json(run.f, "POST", runs, start(b, session.id));
  await waitRun(run.f, b);
  const all = run.events(session.id);
  assert.equal(all.at(-1).data.reason.kind, "completed");
  assert.equal(all.at(-1).data.turn, 2);
  assert.equal(all.filter((e) => e.type === "assistant/message").length, 1);
});

test("DSH SessionQuery 在 Worker 内检索生成中和已完成的消息", async (t) => {
  const { f, release, calls } = await recorded(t, {
    queryWorker: true,
  });
  const { session } = await json(f, "POST", runs, start(a));
  await prefix(f, a);
  async function inspect(text) {
    const namespace = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
    const stub = namespace.get(namespace.idFromName("user:1"));
    const params = new URLSearchParams({ id: session.id, q: text });
    const response = await stub.fetch("https://local.test/query?" + params);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }
  const live = await inspect("问题a");
  assert.equal(live.source, "live");
  assert.equal(live.sessions.length, 1);
  assert.equal(live.sessions[0].live, true);
  assert.equal(live.events[0].type, "user/message");
  release();
  await waitRun(f, a);
  const cold = await inspect("前半段后半段");
  assert.equal(cold.source, "prepared");
  assert.equal(cold.sessions[0].live, false);
  assert.equal(cold.events[0].type, "assistant/message");
  await f.now("2026-10-13T01:01:00Z");
  assert.deepEqual(await inspect("前半段后半段"), cold);
  assert.equal(
    (await f.send("DELETE", sessions + "/" + session.id)).status,
    204,
  );
  assert.equal(calls(), 1);
});

const pngData =
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAYAAAC09K7GAAAAPklEQVR4AQEzAMz/AFBGZIBQRmSAUEZkgFBGZIAAUEZkgFBGZIBQRmSAUEZkgABQRmSAUEZkgFBGZIBQRmSAwAIRuY3rFgoAAAAASUVORK5CYII=";
const attachments = [
  { name: "note.txt", text: "测试附件" },
  {
    name: "picture.png",
    text: "",
    images: [{ mimeType: "image/png", data: pngData }],
  },
];

test("单模型限制用户图片和工具图片总数，不截掉超限的图片", async (t) => {
  let path;
  const { f, calls } = await setup(t, {
    models: [{ id: "fixture-model", custom: true, maxImages: 1 }],
    respond(body, n) {
      return completion(
        "收到",
        body,
        n === 2 ? [{ name: "read", args: { path } }] : [],
      );
    },
  });
  const photo = attachments[1];
  const direct = { ...start(a), attachments: [photo] };
  const excess = await f.send("POST", runs, {
    ...direct,
    attachments: [photo, { ...photo, name: "other.png" }],
  });
  assert.equal(excess.status, 400);
  assert.match((await excess.json()).error, /最多.*1.*张/);
  assert.equal(calls(), 0);

  const { session } = await json(f, "POST", runs, { ...direct, requestId: b });
  assert.equal((await waitRun(f, b)).state, "complete");
  const { messages } = await json(f, "GET", sessions + "/" + session.id);
  path = messages[0].attachments[0].path;
  const response = await f.send("POST", "/api/chat/send", {
    ...direct,
    requestId: undefined,
    sessionId: session.id,
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /最多.*1.*张/);
  assert.equal(calls(), 2);
});

test("单模型图片尺寸覆盖 DSH 附件、多云与工具，不改原图和同供应商其他模型", async (t) => {
  const large = new PhotonImage(
    new Uint8Array(1536 * 512 * 4).fill(255),
    1536,
    512,
  );
  const data = Buffer.from(large.get_bytes()).toString("base64");
  large.free();
  const photo = {
    name: "照片.png",
    text: "",
    images: [{ mimeType: "image/png", data }],
  };
  const sizes = [];
  let path;
  const { f } = await setup(t, {
    models: [
      { id: "fixture-model", custom: true, maxImageDimension: 768 },
      { id: "original" },
    ],
    respond(body, n) {
      for (const message of body.messages) {
        if (!Array.isArray(message.content)) continue;
        for (const item of message.content) {
          if (item.type !== "image_url") continue;
          const bytes = Buffer.from(item.image_url.url.split(",")[1], "base64");
          const { width, height } = imageSize(bytes);
          sizes.push([width, height]);
        }
      }
      return completion(
        "收到",
        body,
        n === 2 ? [{ name: "read", args: { path } }] : [],
      );
    },
  });
  const { session } = await json(f, "POST", runs, {
    ...start(a),
    attachments: [photo],
  });
  assert.equal((await waitRun(f, a)).state, "complete");
  const { messages } = await json(f, "GET", sessions + "/" + session.id);
  path = messages[0].attachments[0].path;
  const preview = await f.send(
    "GET",
    sessions + "/" + session.id + "/attachments/" + path + "/pages/1",
  );
  assert.equal(
    Buffer.from(await preview.arrayBuffer()).toString("base64"),
    data,
  );

  const direct = { ...start(b), requestId: undefined };
  await json(f, "POST", "/api/chat/send", { ...direct, sessionId: session.id });
  await json(f, "POST", "/api/chat/send", {
    ...direct,
    space: "mascot",
    attachments: [photo],
  });
  await json(f, "POST", "/api/chat/send", {
    ...direct,
    model: "original",
    attachments: [photo],
  });
  assert.deepEqual(sizes, [
    [768, 256],
    [768, 256],
    [768, 256],
    [1536, 512],
  ]);
});

test("DSH 附件在 Worker 中经原生循环记录，重载后可读取文件和图片变体", async (t) => {
  const { f, calls, events, release } = await recorded(t, {
    queryWorker: true,
  });
  const { session } = await json(f, "POST", runs, { ...start(a), attachments });
  release();
  await waitRun(f, a);
  const log = events(session.id);
  const message = log.find((e) => e.type === "user/message").data;
  assert.deepEqual(
    message.content.map((c) => c.type),
    ["text", "file", "image"],
  );
  assert.equal(message.source.rpcId, a);
  assert.ok(!JSON.stringify(log).includes(pngData));
  async function read() {
    const ns = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
    const stub = ns.get(ns.idFromName("user:1"));
    const response = await stub.fetch(
      "https://local.test/attachment?id=" + session.id,
    );
    return response.json();
  }
  const result = await read();
  assert.deepEqual(result, { text: "测试附件", width: 2, type: "image/webp" });
  await f.now("2026-10-13T01:02:00Z");
  assert.deepEqual(await read(), result);
  assert.equal(calls(), 1);
  assert.equal(
    (await f.send("DELETE", sessions + "/" + session.id)).status,
    204,
  );
});

test(
  "回复在原件上传中完成时，DSH 等文件入队后自动发送一次",
  { timeout: 15000 },
  async (t) => {
    const { f, release, calls, query } = await recorded(t);
    const { session } = await json(f, "POST", runs, start(a));
    await prefix(f, a);
    const queue = runs + "/queue/" + session.id;
    const meta = Buffer.from(
      JSON.stringify({
        requestId: b,
        content: "",
        attachments: [attachments[0]],
      }),
    );
    const ns = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
    const stub = ns.get(ns.idFromName("user:1"));
    let stream;
    const uploading = stub.fetch("https://local.test" + queue, {
      method: "POST",
      duplex: "half",
      headers: {
        "Content-Type": "application/vnd.four-plans.chat",
        "X-Chat-Sizes": meta.length + ",2",
      },
      body: new ReadableStream({
        start(c) {
          stream = c;
          c.enqueue(Buffer.concat([meta, Buffer.from("a")]));
        },
      }),
    });
    try {
      await vi.waitFor(
        () =>
          assert.ok(
            query("SELECT 1 FROM dsh_chunks WHERE key GLOB 'pending:*'").length,
          ),
        { timeout: 5000 },
      );
      release();
      await vi.waitFor(
        async () =>
          assert.equal(
            (await json(f, "GET", runs + "/" + a)).state,
            "complete",
          ),
        { timeout: 5000 },
      );
    } finally {
      stream.enqueue(Buffer.from("b"));
      stream.close();
    }
    const response = await uploading;
    assert.equal(response.status, 200, await response.clone().text());
    await waitRun(f, a);
    await waitRun(f, b);
    assert.equal(calls(), 2);
    const history = await json(f, "GET", sessions + "/" + session.id);
    assert.equal(
      history.messages[2].content,
      "请阅读附件并根据其中的请求作答。",
    );
    assert.equal(history.messages[2].attachments[0].name, attachments[0].name);
    assert.deepEqual(
      query("SELECT DISTINCT session FROM dsh_attachment_refs").map(
        (r) => r.session,
      ),
      [session.id],
    );
  },
);

test("DSH 仅附件入队，停止重启后编辑文字再继续，保留选型、图片、提取正文和原件", async (t) => {
  const { f, events, release, query } = await recorded(t);
  const { session } = await json(f, "POST", runs, start(a));
  await prefix(f, a);
  const queue = runs + "/queue/" + session.id;
  const meta = new TextEncoder().encode(
    JSON.stringify({
      requestId: b,
      content: "",
      attachments,
      providerId: "fixture",
      model: "gpt-5.4",
      reasoningEffort: "high",
    }),
  );
  const raw = new TextEncoder().encode("原始文件\r\n");
  const response = await f.send(
    "POST",
    queue,
    new Uint8Array([...meta, ...raw]),
    {
      "Content-Type": "application/vnd.four-plans.chat",
      "X-Chat-Sizes": [meta.length, raw.length, 0].join(","),
    },
  );
  assert.equal(response.status, 200, await response.clone().text());
  const fileNames = attachments.map((file) => file.name);
  assert.deepEqual((await response.json())[0].fileNames, fileNames);
  const pending = events(session.id)
    .filter((e) => e.type === "agent/inbox/spliced")
    .flatMap((e) => e.data.inserted)
    .find((m) => m.id === b);
  assert.ok(pending.content.some((block) => block.type === "file"));
  assert.ok(pending.content.some((block) => block.type === "image"));
  assert.doesNotMatch(JSON.stringify(pending), /测试附件|原始文件|iVBORw0KGgo/);
  assert.equal((await f.send("DELETE", runs + "/" + a)).status, 204);
  release();
  await waitRun(f, a);
  await f.now("2026-10-13T01:02:00Z");
  const extra = "c".repeat(32);
  await json(f, "POST", queue, {
    requestId: extra,
    content: "移除我",
    attachments: [attachments[0], { name: "临时.txt", text: "临时" }],
  });
  assert.deepEqual(await json(f, "DELETE", queue + "/" + extra), [
    { id: b, content: "", fileNames },
  ]);
  assert.deepEqual(
    query("SELECT 1 FROM dsh_file_names WHERE name='临时.txt'"),
    [],
  );
  const content = "对照图片和文件";
  assert.deepEqual(await json(f, "POST", queue + "/" + b, { content }), [
    { id: b, content, fileNames },
  ]);
  const base = sessions + "/" + session.id;
  await json(f, "PATCH", base, { model: "o3" });
  assert.equal((await json(f, "POST", queue + "/resume")).id, b);
  await waitRun(f, b);
  const history = await json(f, "GET", base);
  const [question, answer] = history.messages;
  assert.equal(history.session.model, "o3");
  assert.equal(answer.model, "gpt-5.4");
  assert.deepEqual(
    events(session.id).findLast((e) => e.type === "model/selection").data,
    { provider: "fixture", model: "gpt-5.4", reasoningEffort: "high" },
  );
  assert.equal(question.content, content);
  const [note, picture] = fileNames.map((name) =>
    question.attachments.find((file) => file.name === name),
  );
  const files = base + "/attachments/";
  assert.deepEqual(await json(f, "GET", files + note.path), attachments[0]);
  const page = await f.send("GET", files + picture.path + "/pages/1");
  assert.equal(
    Buffer.from(await page.arrayBuffer()).toString("base64"),
    pngData,
  );
  const original = await f.send("GET", base + "/originals/" + note.path);
  assert.deepEqual(new Uint8Array(await original.arrayBuffer()), raw);
});

async function inspectAgent(f, id, method = "GET", selections) {
  const namespace = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
  const stub = namespace.get(namespace.idFromName("user:1"));
  const response = await stub.fetch(
    "https://local.test/agent?" + new URLSearchParams({ id }),
    { method, body: JSON.stringify(selections) },
  );
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}

test("DSH AgentDefaultModel 顺序保存，失败不阻塞后续写入，临时选型不污染默认配置", async (t) => {
  const { f, release, calls } = await recorded(t, { queryWorker: true });
  const selection = {
    provider: "fixture",
    model: "deepseek-v4-flash",
    reasoningEffort: "high",
  };
  const saved = await inspectAgent(f, "", "POST", [
    { provider: "fixture", model: "fixture-model" },
    { provider: "missing", model: "bad" },
    { ...selection, reasoningEffort: "invalid" },
    selection,
  ]);
  assert.deepEqual(saved.saves, [
    "fulfilled",
    "rejected",
    "rejected",
    "fulfilled",
  ]);
  assert.deepEqual(saved.defaults, selection);
  const { session } = await json(f, "POST", runs, start(a));
  await prefix(f, a);
  const live = await inspectAgent(f, session.id);
  release();
  await waitRun(f, a);
  assert.deepEqual(live.agent, {
    status: "running",
    same: true,
    model: { provider: "fixture", model: "fixture-model" },
  });
  assert.deepEqual(live.defaults, selection);
  assert.equal((await inspectAgent(f, session.id)).agent, null);
  await f.now("2026-10-13T01:02:00Z");
  assert.deepEqual((await inspectAgent(f, session.id)).defaults, selection);
  assert.equal(calls(), 1);
});

test("DSH Agent 取消会中止同一轮模型请求并释放实例", async (t) => {
  const { f, release, calls, events } = await recorded(t, {
    queryWorker: true,
  });
  const { session } = await json(f, "POST", runs, start(a));
  await prefix(f, a);
  await inspectAgent(f, session.id, "DELETE");
  release();
  await waitRun(f, a);
  const stopped = await json(f, "GET", runs + "/" + a);
  assert.equal(stopped.state, "interrupted");
  assert.equal(stopped.reply, "前半段");
  assert.equal(
    (await json(f, "GET", sessions + "/" + session.id)).messages.length,
    0,
  );
  assert.deepEqual(events(session.id).at(-1).data.reason, {
    kind: "aborted",
    reason: { kind: "user" },
  });
  assert.equal((await inspectAgent(f, session.id)).agent, null);
  assert.equal(calls(), 1);
});

test("续聊切换到手填模型时，DSH 准备和实际请求均使用本轮选型", async (t) => {
  const models = [];
  const run = await recorded(t, {
    respond(body) {
      models.push(body.model);
      return completion("收到", body);
    },
  });
  const { session } = await json(run.f, "POST", runs, start(a));
  await waitRun(run.f, a);
  const changed = { ...start(b, session.id), model: "manual-text-model" };
  await json(run.f, "POST", runs, changed);
  assert.equal((await waitRun(run.f, b)).state, "complete");
  assert.deepEqual(models, ["fixture-model", changed.model]);
  assert.deepEqual(
    run
      .events(session.id)
      .filter((event) => event.type === "model/selection")
      .map((event) => event.data.model),
    models,
  );
});

test("DSH AgentDefaultModel 用于未指定模型的普通聊天，更换账号模型清除原思考强度", async (t) => {
  const { f, events, release, calls } = await recorded(t, {
    queryWorker: true,
  });
  const choice = {
    provider: "fixture",
    model: "deepseek-v4-flash",
    reasoningEffort: "low",
  };
  await inspectAgent(f, "", "POST", [choice]);
  const request = { ...start(a), providerId: undefined, model: undefined };
  const { session } = await json(f, "POST", runs, request);
  release();
  await waitRun(f, a);
  assert.deepEqual(
    events(session.id).find((e) => e.type === "model/selection")?.data,
    choice,
  );
  await json(f, "PUT", "/api/assistant/settings", {
    providerId: "fixture",
    model: "fixture-model",
  });
  const next = await json(f, "POST", runs, { ...request, requestId: b });
  await waitRun(f, b);
  const expected = { provider: "fixture", model: "fixture-model" };
  assert.deepEqual((await inspectAgent(f, "")).defaults, expected);
  assert.deepEqual(
    events(next.session.id).find((e) => e.type === "model/selection")?.data,
    expected,
  );
  assert.equal(calls(), 2);
});

async function inspectWorkspace(f, id, action) {
  const namespace = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
  const stub = namespace.get(namespace.idFromName("user:1"));
  const params = new URLSearchParams({ id });
  if (action === "stop") params.set("stop", "1");
  const response = await stub.fetch("https://local.test/workspace?" + params, {
    method: action ? "POST" : "GET",
  });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}

test("DSH WorkspaceRegistry 后台任务校验活动状态，跨请求和重建保留归属，删除后清除登记", async (t) => {
  const { f, release, calls } = await recorded(t, { queryWorker: true });
  const { session } = await json(f, "POST", runs, start(a));
  await prefix(f, a);
  const live = await inspectWorkspace(f, session.id, "archive");
  release();
  await waitRun(f, a);
  assert.deepEqual(live.refused, [{ kind: "turn" }]);
  assert.deepEqual(live.members, [session.id]);
  assert.equal(live.status, "ok");
  const second = await json(f, "POST", runs, start(b));
  await waitRun(f, b);
  assert.equal(calls(), 2);
  const next = await inspectWorkspace(f, second.session.id);
  assert.deepEqual(next.members, [second.session.id, session.id]);
  await json(f, "PATCH", sessions + "/" + session.id, { pinned: true });
  assert.deepEqual((await inspectWorkspace(f, session.id)).pinned, [
    session.id,
  ]);
  await f.now("2026-10-13T01:02:00Z");
  const cold = await inspectWorkspace(f, session.id);
  assert.equal(cold.id, live.id);
  assert.deepEqual(cold.members, next.members);
  assert.deepEqual(cold.pinned, [session.id]);
  await json(f, "PATCH", sessions + "/" + session.id, { pinned: false });
  assert.deepEqual((await inspectWorkspace(f, session.id)).pinned, []);
  assert.deepEqual(
    (await inspectWorkspace(f, session.id, "archive")).archived,
    [session.id],
  );
  assert.equal(
    (await f.send("DELETE", sessions + "/" + session.id)).status,
    204,
  );
  const after = await inspectWorkspace(f, session.id);
  assert.deepEqual(after.members, [second.session.id]);
  assert.deepEqual(after.archived, []);
});

test("DSH WorkspaceRegistry 显式停止并归档会中断生成且保留已收到的片段", async (t) => {
  const { f, release, calls } = await recorded(t, { queryWorker: true });
  const { session } = await json(f, "POST", runs, start(a));
  await prefix(f, a);
  const stopped = await inspectWorkspace(f, session.id, "stop");
  release();
  await waitRun(f, a);
  const result = await json(f, "GET", runs + "/" + a);
  assert.equal(result.state, "interrupted");
  assert.equal(result.reply, "前半段");
  assert.deepEqual(stopped.archived, [session.id]);
  assert.equal(calls(), 1);
});

test(
  "DSH Session Controller 在生成中重连可见已输出内容，网关停止后仅保留前缀",
  { timeout: 10000 },
  async (t) => {
    const { f, release, calls } = await recorded(t, { queryWorker: true });
    const { session } = await json(f, "POST", runs, start(a));
    await prefix(f, a);
    async function inspect(method = "GET") {
      const ns = await f.mf.getDurableObjectNamespace("CHAT_RUNS");
      const stub = ns.get(ns.idFromName("user:1"));
      const response = await stub.fetch(
        "https://local.test/follow?id=" + session.id,
        { method },
      );
      assert.equal(response.status, 200, await response.clone().text());
      return response.json();
    }
    const { frame, state } = await inspect();
    assert.equal(state.running, true);
    assert.equal(frame.type, "snapshot");
    assert.equal(frame.cursor, state.cursor);
    assert.ok(frame.assistantStream.revision > 0);
    const attempt = frame.assistantStream.activeAttempt;
    assert.equal(
      expandAssistantStream(attempt.stream).find(
        (e) => e.chunk.type === "text-delta",
      ).chunk.text,
      "前半段",
    );
    assert.deepEqual(
      (await inspect()).frame.assistantStream,
      frame.assistantStream,
    );
    assert.deepEqual(await inspect("DELETE"), { accepted: true });
    release();
    await waitRun(f, a);
    await f.now("2026-10-13T01:01:00Z");
    const cold = await inspect();
    assert.equal(cold.state.active, false);
    assert.equal(cold.frame.assistantStream.activeAttempt, undefined);
    const reply = cold.frame.records.find(
      (r) => r.event.type === "assistant/message",
    ).event.data;
    assert.equal(reply.interrupted, true);
    assert.equal(reply.message.content[0].text, "前半段");
    assert.equal(calls(), 1);
  },
);

test(
  "DSH 浏览器客户端复用网关连接，跟随原生循环、重连、再次发送与释放",
  { timeout: 18000 },
  async (t) => {
    const { f, release, calls } = await setup(t);
    const { startClient } = await import("../../web/test/session-client.mjs");
    const {
      session: { id },
    } = await json(f, "POST", runs, start(a));
    await prefix(f, a);
    const { host, sockets } = await startClient(f);
    const { sessions: controller } = host.ctx;
    const off = host.openSession(id);
    let session;
    async function until(label, predicate) {
      for (let i = 0; i < 130; i++) {
        if (predicate()) return;
        await delay(25);
      }
      assert.fail(
        label +
          " " +
          JSON.stringify({
            sockets: sockets.map((s) => s.readyState),
            list: controller.list.getSnapshot().phase,
            state: session?.getSnapshot(),
          }).slice(0, 600),
      );
    }
    try {
      await until("会话目录", () => controller.binding(id));
      session = controller.binding(id).session;
      const { eventSource } = controller.binding(id);
      await until("首次跟随", () => session.getSnapshot().openState === "open");
      assert.equal(session.getSnapshot().running, true);
      assert.equal(sockets.length, 1);
      assert.ok(
        eventSource
          .getSnapshot()
          .entries.some((e) => e.event.type === "user/message"),
      );
      const liveText = () =>
        eventSource
          .getSnapshot()
          .entries.filter(
            (e) =>
              e.event.type === "assistant/live-chunk" &&
              e.event.data.chunk.type === "text-delta",
          )
          .map((e) => e.event.data.chunk.text)
          .join("");
      assert.equal(liveText(), "前半段");
      sockets[0].close();
      await until(
        "重连",
        () =>
          sockets.length >= 2 &&
          session.getSnapshot().openState === "open" &&
          host.ctx.connection.generation.getSnapshot()?.id > 1,
      );
      await until("重连补齐片段", () => liveText() === "前半段");
      release();
      await waitRun(f, a);
      const replies = () =>
        eventSource
          .getSnapshot()
          .entries.filter((e) => e.event.type === "assistant/message");
      await until(
        "第一轮结束",
        () => replies().length === 1 && !session.getSnapshot().running,
      );
      assert.equal(
        replies()[0].event.data.message.content[0].text,
        "前半段后半段",
      );
      assert.equal(liveText(), "");
      await json(f, "POST", runs, start(b, id));
      await waitRun(f, b);
      await until("连续两轮", () => replies().length === 2);
      const page = async (beforeSeq) => {
        const result = await host.ctx.remote.session.page({
          address: { kind: "session", sessionId: id },
          maxMessages: 1,
          beforeSeq,
        });
        assert.equal(result.ok, true, result.error?.message);
        return result.value;
      };
      const newest = await page();
      assert.equal(newest.hasMore, true);
      const firstSeq = newest.records[0].event.seq;
      const previous = await page(firstSeq);
      assert.ok(previous.records.length);
      assert.ok(previous.records.every((r) => r.event.seq < firstSeq));
      assert.equal(calls(), 2);
      off();
      await until("释放", () => !controller.binding(id));
      const close = host.openSession(id);
      await until("重新打开", () => controller.binding(id));
      const cold = controller.binding(id);
      await until(
        "冷读",
        () => cold.session.getSnapshot().openState === "open",
      );
      assert.equal(
        cold.eventSource
          .getSnapshot()
          .entries.filter((e) => e.event.type === "assistant/message").length,
        2,
      );
      close();
      assert.equal((await f.send("DELETE", sessions + "/" + id)).status, 204);
      await until("删除", () => !controller.list.getSnapshot().byId[id]);
    } finally {
      release();
      await host.dispose();
    }
  },
);
test(
  "DSH 浏览器客户端等待新会话入列，卸载后后台仍完成生成",
  { timeout: 15000 },
  async (t) => {
    const { f, release, calls } = await setup(t);
    const { startClient } = await import("../../web/test/session-client.mjs");
    const { host } = await startClient(f);
    const { sessions: controller } = host.ctx;
    let id;
    try {
      for (
        let i = 0;
        i < 120 && controller.list.getSnapshot().phase !== "ready";
        i++
      )
        await delay(25);
      assert.equal(controller.list.getSnapshot().phase, "ready");
      const leave = host.openSession("legacy");
      assert.equal(controller.binding("legacy"), undefined);
      leave();
      const job = await json(f, "POST", runs, start(a));
      id = job.session.id;
      host.openSession(id);
      await prefix(f, a);
      const snapshot = () => controller.binding(id)?.session.getSnapshot();
      for (let i = 0; i < 120 && snapshot()?.openState !== "open"; i++)
        await delay(25);
      assert.equal(snapshot()?.openState, "open");
      assert.equal(snapshot().running, true);
    } finally {
      await host.dispose();
      release();
    }
    await waitRun(f, a);
    const history = await json(f, "GET", sessions + "/" + id);
    assert.equal(history.messages.at(-1).content, "前半段后半段");
    assert.equal(calls(), 1);
  },
);

for (const revoke of [false, true])
  test("业务工具续轮重新校验供应商" + (revoke ? "撤销" : "换钥"), async (t) => {
    const keys = [];
    const gate = Promise.withResolvers();
    const called = Promise.withResolvers();
    const { f } = await setup(t, {
      respond: async (body, n, headers) => {
        keys.push(headers.get("Authorization"));
        if (n === 1) {
          called.resolve();
          await gate.promise;
          return completion("", body, ["read_plans"]);
        }
        return completion("完成", body);
      },
    });
    await json(f, "POST", runs, { ...start(a), includeContext: true });
    try {
      await called.promise;
      await json(f, "PUT", "/api/settings/llm-providers", {
        id: "fixture",
        name: "测试",
        protocol: "openai",
        baseUrl: "https://chat.local.test",
        defaultModel: "fixture-model",
        ...(revoke
          ? { apiKey: "", clearApiKey: true }
          : { apiKey: "new-fixture-key" }),
      });
    } finally {
      gate.resolve();
    }
    const result = await waitRun(f, a);
    assert.deepEqual(
      keys,
      revoke
        ? ["Bearer fixture-key"]
        : ["Bearer fixture-key", "Bearer new-fixture-key"],
    );
    assert.equal(result.state, revoke ? "failed" : "complete");
    if (revoke) assert.equal(result.status, 400);
    const restored = await json(f, "GET", runs + "/" + a);
    assert.equal(restored.state, revoke ? "failed" : "complete");
    assert.doesNotMatch(JSON.stringify(restored), /fixture-key/);
    assert.doesNotMatch(JSON.stringify(result), /fixture-key/);
  });

test("原文件随请求流式入库，重复发送不重复生成，跨会话读取失败，删除清理", async (t) => {
  const { f, release, calls } = await setup(t, {
    respond: (request, n) => {
      if (n === 1) {
        const [{ path }] = JSON.parse(
          request.messages.at(-1).content.split("附件清单：")[1],
        );
        return completion("", request, [{ name: "read", args: { path } }]);
      }
      assert.match(JSON.stringify(request.messages.at(-1)), /提取的内容/);
      return completion("读完了", request);
    },
  });
  const body = {
    ...start(a),
    attachments: [{ name: "城市.txt", text: "提取的内容" }],
  };
  const raw = new TextEncoder().encode("真实原文\r\n");
  const meta = new TextEncoder().encode(JSON.stringify(body));
  const send = (size = raw.length) =>
    f.send("POST", runs, new Uint8Array([...meta, ...raw]), {
      "Content-Type": "application/vnd.four-plans.chat",
      "X-Chat-Sizes": meta.length + "," + size,
    });
  // A rejected upload has no prompt, receipt or published conversation.
  assert.equal((await send(raw.length - 1)).status, 400);
  assert.equal(calls(), 0);
  assert.equal((await f.send("GET", runs + "/" + a)).status, 404);
  assert.deepEqual(
    (await json(f, "GET", sessions + "?space=chat")).sessions,
    [],
  );
  const res = await send();
  assert.equal(res.status, 200, await res.clone().text());
  const {
    session: { id },
  } = await res.json();
  release();
  await waitRun(f, a);
  assert.equal((await send()).status, 200);
  assert.equal(calls(), 2);
  const base = sessions + "/" + id;
  const history = await json(f, "GET", base);
  assert.ok(
    history.messages.length,
    JSON.stringify(await json(f, "GET", runs + "/" + a)).slice(0, 850),
  );
  const path = history.messages[0].attachments[0].path;
  assert.deepEqual(await json(f, "GET", base + "/originals"), [path]);
  const badMeta = new TextEncoder().encode(
    JSON.stringify({ ...body, ...start(b, id) }),
  );
  const rejected = await f.send(
    "POST",
    runs,
    new Uint8Array([...badMeta, ...raw, 42]),
    {
      "Content-Type": "application/vnd.four-plans.chat",
      "X-Chat-Sizes": badMeta.length + "," + raw.length,
    },
  );
  assert.equal(rejected.status, 400);
  assert.deepEqual(await json(f, "GET", base + "/originals"), [path]);
  const get = async (id) =>
    f.send("GET", sessions + "/" + id + "/originals/" + path);
  const file = await get(id);
  assert.equal(file.status, 200);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), raw);
  const bucket = await f.mf.getR2Bucket("FILES");
  const originals = await bucket.list({ prefix: "originals/" });
  const uploaded = await Promise.all(
    originals.objects.map(async ({ key }) => (await bucket.get(key)).text()),
  );
  assert.ok(uploaded.includes("真实原文\r\n"));
  const saved = await f.db
    .prepare("SELECT content,object_key FROM ai_chat_attachments WHERE path=?")
    .bind(path)
    .first();
  assert.equal(saved.content, "");
  assert.equal(await (await bucket.get(saved.object_key)).text(), "提取的内容");
  assert.equal((await get("1".repeat(24))).status, 404);
  assert.equal((await f.send("DELETE", base)).status, 204);
  assert.equal((await get(id)).status, 404);
});

test("侧聊复用分支切点，独立运行，主会话不继承侧聊消息", async (t) => {
  const seen = [];
  const { f, calls } = await setup(t, {
    respond: (body, n) => {
      seen.push(JSON.stringify(body.messages));
      return completion("轮次" + n, body);
    },
  });
  const {
    session: { id },
  } = await json(f, "POST", runs, { ...start(a), persona: "strict_coach" });
  await waitRun(f, a);
  await json(f, "POST", runs, start(b, id));
  await waitRun(f, b);
  const path = sessions + "/" + id + "/branches";
  assert.equal(
    (await f.send("POST", path, { messageId: "d".repeat(32) })).status,
    404,
  );
  const side = await json(f, "POST", path, { messageId: a });
  assert.equal(side.inherited, 2);
  const send = async (id, sessionId, content) => {
    await json(f, "POST", runs, {
      requestId: id,
      space: "chat",
      sessionId,
      content,
    });
    await waitRun(f, id);
  };
  await send("c".repeat(32), side.id, "侧聊私有");
  const trace = await json(f, "GET", sessions + "/" + side.id + "/trajectory");
  assert.equal(
    trace.runs.at(-1).records.find((r) => r.options?.engine)?.options.engine,
    "DSH",
    JSON.stringify(
      trace.runs.at(-1).records.map((r) => [r.kind, r.options]),
    ).slice(-350),
  );
  assert.match(seen[2], /四格计划的 AI 助手/);
  assert.match(seen[2], /励志监督者/);
  assert.match(seen[2], /轮次1/);
  assert.doesNotMatch(seen[2], /轮次2/);
  await json(f, "PATCH", sessions + "/" + side.id, { persona: "" });
  await send("d".repeat(32), id, "主会话继续");
  assert.match(seen[3], /励志监督者/);
  assert.doesNotMatch(seen[3], /侧聊私有/);
  await send("e".repeat(32), side.id, "侧聊第二轮");
  assert.doesNotMatch(seen[4], /励志监督者|当前角色|聊天性格/);
  assert.match(seen[4], /侧聊私有/);
  assert.doesNotMatch(seen[4], /主会话继续/);
  assert.equal(calls(), 5);
  const overview = await json(f, "GET", sessions + "/" + side.id + "/overview");
  assert.equal(overview.runs.length, 2);
  assert.equal(overview.runs.at(-1).label, "侧聊第二轮");
  assert.ok(overview.runs.every((run) => !("records" in run)));
  assert.deepEqual(
    (await json(f, "GET", sessions + "?space=chat")).sessions.map((s) => s.id),
    [id],
  );
  assert.equal((await json(f, "GET", path))[0].state, "complete");
  assert.equal((await f.send("DELETE", sessions + "/" + id)).status, 409);
  assert.equal((await f.send("DELETE", sessions + "/" + side.id)).status, 204);
  assert.deepEqual(await json(f, "GET", path), []);
});

test("侧聊创建时依次使用单独设置、全局默认、主会话模型，已有分支不变", async (t) => {
  const sent = [];
  const { f, events } = await recorded(t, {
    respond(body, n, headers) {
      sent.push([body.model, headers.get("authorization")]);
      return completion("回复" + n, body);
    },
  });
  const { session } = await json(f, "POST", runs, start(a));
  await waitRun(f, a);
  const path = sessions + "/" + session.id + "/branches";
  const settings = "/api/assistant/settings";
  const providers = "/api/settings/llm-providers";
  const side = { providerId: "other", model: "side-model" };
  await json(f, "PUT", providers, {
    id: side.providerId,
    name: "侧聊",
    protocol: "openai",
    apiKey: "side-key",
    baseUrl: "https://other.local.test",
    defaultModel: side.model,
  });
  const globalModel = { providerId: side.providerId, model: "global-model" };
  await json(f, "PUT", settings, { ...globalModel, featureModels: { side } });
  const custom = await json(f, "POST", path, { messageId: a });
  await json(f, "PUT", settings, { featureModels: { chat: side } });
  const following = await json(f, "POST", path, {});
  await json(f, "PUT", settings, { providerId: "", model: "" });
  const inherited = await json(f, "POST", path, {});
  // The side panel sends just the child id and content, with no model override.
  const send = async (sessionId, requestId) => {
    await json(f, "POST", runs, {
      space: "chat",
      sessionId,
      requestId,
      content: "继续讨论",
    });
    assert.equal((await waitRun(f, requestId)).state, "complete");
  };
  await send(custom.id, b);
  await send(following.id, "c".repeat(32));
  await send(inherited.id, "d".repeat(32));
  assert.deepEqual(sent, [
    ["fixture-model", "Bearer fixture-key"],
    ["side-model", "Bearer side-key"],
    [globalModel.model, "Bearer side-key"],
    ["fixture-model", "Bearer fixture-key"],
  ]);
  const detail = await json(f, "GET", sessions + "/" + custom.id);
  assert.equal(detail.session.providerId, side.providerId);
  assert.equal(detail.session.model, side.model);
  assert.equal(detail.messages[1].model, "fixture-model");
  assert.equal(detail.messages.at(-1).model, side.model);
  assert.deepEqual(
    events(custom.id).findLast((event) => event.type === "model/selection")
      .data,
    { provider: side.providerId, model: side.model },
  );
  assert.equal(
    (await json(f, "GET", sessions + "/" + session.id)).session.model,
    "fixture-model",
  );

  await json(f, "PUT", settings, { featureModels: { side } });
  assert.equal(
    (await f.send("DELETE", providers + "/" + side.providerId)).status,
    200,
  );
  assert.equal((await f.send("POST", path, {})).status, 400);
  assert.equal((await json(f, "GET", path)).length, 3);
});

test("主会话与原生侧聊并行，重复提交复用同一任务，停止分支不影响主会话", async (t) => {
  const gate = Promise.withResolvers();
  t.onTestFinished(() => gate.resolve());
  const { f, calls } = await setup(t, {
    respond: async (body, n) => {
      if (n === 1) return completion("第一轮", body);
      if (n === 3) return completion("主会话仍可生成", body);
      const stream = completion("前半段", body);
      const first = (await stream.text()).split("\n\n")[0];
      return new Response(
        new ReadableStream({
          async start(c) {
            c.enqueue(new TextEncoder().encode(first + "\n\n"));
            await gate.promise;
            try {
              c.close();
            } catch {}
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  const {
    session: { id },
  } = await json(f, "POST", runs, start(a));
  await waitRun(f, a);
  const parent = sessions + "/" + id;
  const user = (await json(f, "GET", parent)).messages[0];
  const child = await json(f, "POST", parent + "/branches", {
    messageId: user.id,
  });
  assert.equal(child.inherited, 1);
  const input = {
    space: "chat",
    requestId: b,
    sessionId: child.id,
    content: "继续分支",
  };
  await json(f, "POST", runs, input);
  await prefix(f, b);
  await json(f, "POST", runs, input);
  const c = "c".repeat(32);
  await json(f, "POST", runs, start(c, id));
  await waitRun(f, c);
  assert.equal(
    (await json(f, "GET", parent)).messages.at(-1).content,
    "主会话仍可生成",
  );
  assert.equal((await f.send("DELETE", runs + "/" + b)).status, 204);
  gate.resolve();
  await waitRun(f, b);
  assert.equal((await json(f, "GET", runs + "/" + b)).state, "interrupted");
  assert.equal(
    (await json(f, "GET", sessions + "/" + child.id)).messages.length,
    1,
  );
  assert.equal(calls(), 3);
});

test("混合历史侧聊完整继承 D1 上下文，指定模型仍只可讨论", async (t) => {
  const seen = [];
  const { f, calls } = await setup(t, {
    respond: (body, n) => {
      seen.push(body);
      return completion("回复" + n, body);
    },
  });
  const {
    session: { id },
  } = await json(f, "POST", "/api/chat/send", start(a));
  await json(f, "POST", runs, start(b, id));
  await waitRun(f, b);
  const side = await json(f, "POST", sessions + "/" + id + "/branches", {});
  assert.equal(side.inherited, 4);
  assert.equal(
    (await f.send("POST", "/api/chat/send", start("e".repeat(32), side.id)))
      .status,
    409,
  );
  const c = "c".repeat(32);
  await json(f, "POST", runs, {
    requestId: c,
    sessionId: side.id,
    space: "chat",
    content: "继续讨论",
  });
  await waitRun(f, c);
  const d = "d".repeat(32);
  await json(f, "POST", runs, start(d, side.id));
  await waitRun(f, d);
  assert.equal(calls(), 4);
  for (const body of seen.slice(2)) {
    assert.match(JSON.stringify(body.messages), /问题a.*回复1.*问题b.*回复2/);
    assert.equal(body.tools?.length ?? 0, 0);
  }
  assert.match(JSON.stringify(seen[3].messages), /继续讨论.*回复3/);
});

test("纯讨论侧聊经 Controller 入队后同样能压缩恢复，不改写主会话", async (t) => {
  const requests = [];
  const run = await recorded(t, {
    respond(body, n) {
      requests.push(body);
      if (n === 2)
        return Response.json(
          {
            error: {
              code: "context_length_exceeded",
              message: "context length exceeded",
            },
          },
          { status: 400 },
        );
      return completion(["", "已记录", "", "分支摘要", "分支回复"][n], body);
    },
  });
  const { session } = await json(run.f, "POST", runs, {
    ...start(a),
    content: "主会话约定".repeat(160),
  });
  await waitRun(run.f, a);
  const side = await json(
    run.f,
    "POST",
    sessions + "/" + session.id + "/branches",
    {},
  );
  const turn = {
    sessionId: side.id,
    requestId: b,
    space: "chat",
    content: "继续",
  };
  await json(run.f, "POST", runs, turn);
  assert.equal((await savedMessage(run.f, b)).content, "分支回复");
  assert.match(JSON.stringify(requests[1].messages), /主会话约定/);
  assert.match(
    requests[2].messages[0].content,
    /context summarization assistant/,
  );
  assert.match(requests[3].messages[0].content, /分支摘要/);
  assert.ok(requests.slice(1).every((req) => !req.tools?.length));
  const messages = run
    .events(side.id)
    .filter((e) => e.type === "user/message" && e.data.source.rpcId === b);
  assert.equal(messages.length, 1);
  const summary = (id) =>
    run.f.db
      .prepare("SELECT context_summary FROM ai_chat_sessions WHERE id=?")
      .bind(id)
      .first("context_summary");
  assert.equal(await summary(side.id), "分支摘要");
  assert.ok(!(await summary(session.id)));
  assert.equal((await json(run.f, "POST", runs, turn)).state, "complete");
  assert.equal(run.calls(), 4);
});

test(
  "页面共用 DSH 订阅，断线补齐同一请求，队列和任务回执跨窗口同步",
  { timeout: 18000 },
  async (t) => {
    const { f, release, calls } = await setup(t);
    const { startClient } = await import("../../web/test/session-client.mjs");
    const { host, sockets, followRun, watchRuns } = await startClient(f);
    const peer = await startClient(f);
    const other = peer.host.ctx;
    const handle = { current: Promise.resolve(host.ctx) };
    const original = globalThis.fetch;
    const reads = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((path, ...args) => {
      if (typeof path !== "string" || !path.startsWith(runs + "/"))
        return original(path, ...args);
      reads.push(path);
      return f.send("GET", path);
    });
    const generation = new AbortController();
    const shown = [],
      traces = [],
      notices = [];
    const unsubscribe = host.ctx.remote.$on("chat/run", (event) =>
      notices.push(event),
    );
    const peerEvents = [];
    const stop = watchRuns(
      other,
      () => {},
      (event) => peerEvents.push(event),
    );
    let closePeer;
    const controller = host.ctx.sessions;
    try {
      const job = await json(f, "POST", runs, start(a));
      const id = job.session.id;
      const queue = runs + "/queue/" + id;
      closePeer = peer.host.openSession(id);
      await vi.waitFor(() => assert.ok(other.sessions.binding(id)));
      const changes = [];
      const following = followRun(
        handle,
        job,
        generation.signal,
        (text) => shown.push(text),
        (frame) => traces.push(frame),
        (value) => changes.push(value),
      );
      following.catch(() => {});
      await vi.waitFor(() => assert.equal(shown.at(-1), "前半段"), {
        timeout: 4500,
      });
      const binding = controller.binding(id);
      assert.equal(binding.session.getSnapshot().running, true);
      const inbox = binding.session.projections.faceOf("inbox");
      const pending = () => inbox.getSnapshot()?.["next-turn"] ?? [];
      await json(f, "POST", queue, { requestId: b, content: "第二问" });
      await vi.waitFor(() => assert.equal(pending()[0]?.id, b), {
        timeout: 3000,
      });
      assert.equal(pending()[0].queuedFor, id);
      await json(f, "POST", queue + "/" + b, { content: "编辑后的问题" });
      await vi.waitFor(() =>
        assert.equal(pending()[0]?.content[0].text, "编辑后的问题"),
      );
      await vi.waitFor(() =>
        assert.equal(
          other.sessions
            .binding(id)
            .session.projections.faceOf("inbox")
            .getSnapshot()?.["next-turn"]?.[0]?.content[0].text,
          "编辑后的问题",
        ),
      );
      assert.equal(sockets.length, 1);
      sockets[0].close();
      await vi.waitFor(
        () =>
          assert.ok(
            sockets.length >= 2 &&
              host.ctx.connection.generation.getSnapshot()?.id > 1 &&
              binding.session.getSnapshot().openState === "open",
          ),
        { timeout: 4500 },
      );
      assert.equal(shown.at(-1), "前半段");
      await vi.waitFor(
        () => assert.equal(pending()[0]?.content[0].text, "编辑后的问题"),
        { timeout: 3500 },
      );
      assert.ok(
        traces.some((frame) =>
          frame.records?.some((record) => record.kind === "message"),
        ),
      );
      release();
      const end = await following;
      assert.equal(end.type, "saved");
      assert.equal(
        end.next?.id,
        b,
        JSON.stringify(notices.filter((n) => n.type === "state")).slice(-700),
      );
      await waitRun(f, b);
      await vi.waitFor(() =>
        assert.ok(
          notices.some((n) => n.job?.id === b && n.job.state === "complete"),
        ),
      );
      await vi.waitFor(() =>
        assert.ok(
          peerEvents.some((n) => n.job?.id === b && n.job.state === "complete"),
        ),
      );
      await f.send("POST", runs + "/" + b + "/seen");
      await vi.waitFor(() =>
        assert.ok(peerEvents.some((n) => n.type === "seen" && n.id === b)),
      );
      assert.equal(peer.sockets.length, 1);
      assert.equal(calls(), 2);
      assert.ok(shown.every((text) => "前半段后半段".startsWith(text)));
      assert.ok(reads.every((path) => path === runs + "/" + a + "?trace=1"));
      assert.equal(controller.binding(id), undefined);
    } finally {
      release();
      generation.abort();
      unsubscribe();
      stop();
      closePeer?.();
      await peer.host.dispose();
      await host.dispose();
    }
  },
);
