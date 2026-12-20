import { DatabaseSync } from "node:sqlite";
import { ChatRuns } from "../.wrangler/test-worker/index.js";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import { chatEvents, completion, disableChatTitles } from "./chat-fixture.mjs";

const runs = "/api/chat/runs";
const sessions = "/api/chat/sessions";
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
async function setup(t, { titles = false, empty = false, holdCall = 1 } = {}) {
  let calls = 0;
  const gate = Promise.withResolvers();
  t.after(() => gate.resolve());
  const f = await fixture(t, {
    outboundService: async (req) => {
      calls++;
      const body = await req.json();
      if (empty && calls === 1) return completion("", body);
      if (calls !== holdCall) return completion("另一个对话", body);
      return new Response(
        new ReadableStream({
          async start(c) {
            const send = (text) => c.enqueue(new TextEncoder().encode(text));
            send('data: {"choices":[{"delta":{"content":"前半段"}}]}\n\n');
            await gate.promise;
            send(
              'data: {"choices":[{"delta":{"content":"后半段"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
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
  });
  return { f, release: gate.resolve, calls: () => calls };
}
async function prefix(f, id) {
  const received = [];
  for await (const event of chatEvents(
    await f.send("GET", runs + "/" + id + "/stream"),
  )) {
    received.push(event);
    if (event.type === "delta") break;
  }
  assert.equal(received.at(-1).text, "前半段");
  return received.length;
}
async function frames(f, id, after = 0) {
  const output = [];
  for await (const event of chatEvents(
    await f.send("GET", runs + "/" + id + "/stream?after=" + after),
  ))
    output.push(event);
  return output;
}
test(
  "后台生成先登记，断开后并行聊天，按位置补发，同一请求只运行一次",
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
    const cursor = await prefix(f, a);
    assert.equal((await f.send("POST", runs, start(b, sid))).status, 409);
    assert.equal((await f.send("DELETE", sessions + "/" + sid)).status, 409);
    const other = await json(f, "POST", runs, start(b));
    assert.notEqual(other.session.id, sid);
    assert.match((await frames(f, b)).at(-1).type, /done|saved/);
    const resume = frames(f, a, cursor);
    const viewer = frames(f, a);
    await prefix(f, a);
    release();
    const [tail, whole] = await Promise.all([resume, viewer]);
    assert.equal(
      tail
        .filter((e) => e.type === "delta")
        .map((e) => e.text)
        .join(""),
      "后半段",
    );
    assert.equal(
      whole
        .filter((e) => e.type === "delta")
        .map((e) => e.text)
        .join(""),
      "前半段后半段",
    );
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
  "停止保留部分文本，迟到内容不写入正式消息，重复停止不影响下一轮",
  { timeout: 15000 },
  async (t) => {
    const { f, release } = await setup(t);
    const { session } = await json(f, "POST", runs, start(a));
    await prefix(f, a);
    assert.equal((await f.send("DELETE", runs + "/" + a)).status, 204);
    release();
    await frames(f, a);
    const stopped = await json(f, "GET", runs + "?session=" + session.id);
    assert.equal(stopped.state, "interrupted");
    assert.equal(stopped.reply, "前半段");
    assert.equal(
      (await json(f, "GET", sessions + "/" + session.id)).messages.length,
      0,
    );
    await json(f, "POST", runs, start(b, session.id));
    assert.equal((await f.send("DELETE", runs + "/" + a)).status, 204);
    await frames(f, b);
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
    await frames(f, b);
    // Seed both recovery windows: a pre-commit checkpoint and a committed D1 reply.
    const store = new DatabaseSync(":memory:");
    t.after(() => store.close());
    let startup;
    const ctx = {
      storage: {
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
    new ChatRuns(ctx, env);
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
    const recovered = new ChatRuns(ctx, env);
    await startup;
    const get = async (id) =>
      (
        await recovered.fetch(
          new Request("https://local.test" + runs + "/" + id),
        )
      ).json();
    assert.equal((await get(b)).state, "complete");
    const halted = await get(a);
    release();
    assert.equal(halted.state, "interrupted");
    assert.equal(halted.reply, "前半段");
    assert.equal(
      (await json(f, "POST", runs, start(a))).session.id,
      job.session.id,
    );
    assert.equal(calls(), 2);
  },
);
test(
  "沙盒后台生成时可另聊，断开后回放工具进度，完成的文件可下载并通过历史重新打开",
  { timeout: 15000 },
  async (t) => {
    const entered = Promise.withResolvers(),
      release = Promise.withResolvers();
    let model = 0,
      invocations = 0;
    t.after(() => release.resolve());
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
    for await (const e of chatEvents(
      await f.send("GET", runs + "/" + a + "/stream"),
    )) {
      if (e.record?.toolName === "run_skill") {
        assert.equal(e.record.state, "running");
        break;
      }
    }
    await json(f, "POST", runs, start(b));
    await frames(f, b);
    assert.equal((await json(f, "GET", runs + "/" + a)).state, "running");
    release.resolve();
    const end = await frames(f, a);
    assert.match(end.at(-1).type, /done|saved/);
    const detail = await json(f, "GET", sessions + "/" + job.session.id);
    assert.equal(detail.messages.at(-1).toolCalls[0].state, "complete");
    const path = "/api/chat/artifacts/" + a + "/test.txt";
    assert.ok(detail.messages.at(-1).content.includes(path));
    assert.equal(await (await f.send("GET", path)).text(), "content");
    assert.equal(invocations, 1);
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
  await frames(f, a);
  assert.equal(
    (await json(f, "GET", sessions + "/" + first.session.id)).session.title,
    "自定义",
  );
  const second = await json(f, "POST", runs, start(b));
  await frames(f, b);
  assert.equal(
    (await json(f, "GET", sessions + "/" + second.session.id)).session.title,
    "另一个对话",
  );
});
for (const round of [1, 2]) {
  test(`第${round}轮后台生成完成时保留途中更改的会话选项`, async (t) => {
    const { f, release } = await setup(t, { holdCall: round });
    let sid;
    if (round === 2) {
      const first = await json(f, "POST", runs, {
        ...start(b),
        includeContext: true,
      });
      sid = first.session.id;
      await frames(f, b);
    }
    const job = await json(f, "POST", runs, {
      ...start(a, sid),
      includeContext: true,
    });
    const path = sessions + "/" + job.session.id;
    await prefix(f, a);
    const changed = await json(f, "PATCH", path, {
      includeContext: false,
      persona: "warm_cheer",
      model: "next-model",
    });
    release();
    await frames(f, a);
    const finished = await json(f, "GET", runs + "/" + a);
    assert.equal(finished.state, "complete", JSON.stringify(finished));
    const { session, messages } = await json(f, "GET", path);
    assert.equal(messages.at(-1).model, "fixture-model");
    assert.equal(session.includeContext, false);
    assert.equal(session.persona, changed.persona);
    assert.equal(session.model, changed.model);
    assert.equal(session.providerId, changed.providerId);
    assert.deepEqual(finished.session, session);
  });
}

test("首轮模型失败后重新打开仍可重试，同一 ID 不自动重跑", async (t) => {
  const { f, calls } = await setup(t, { empty: true });
  const first = await json(f, "POST", runs, start(a));
  await frames(f, a);
  const progress = await json(f, "GET", runs + "?session=" + first.session.id);
  assert.equal(progress.state, "failed");
  assert.equal(progress.content, "问题a");
  assert.ok(progress.error);
  assert.equal((await json(f, "POST", runs, start(a))).state, "failed");
  assert.equal(calls(), 1);
  await json(f, "POST", runs, start(b, first.session.id));
  await frames(f, b);
  assert.equal(
    (await json(f, "GET", sessions + "/" + first.session.id)).messages.length,
    2,
  );
});
