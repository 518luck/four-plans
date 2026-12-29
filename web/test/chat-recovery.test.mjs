// @vitest-environment node
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import {
  admissionUncertain,
  chatQueue,
  followRun,
  newRequestId,
  restoreChatRun,
  startRun,
  lastChat,
} from "../src/chatRuns.ts";
import { logger } from "../../shared/logger.ts";
import { originalUpload } from "../src/chatDock/upload.ts";
import { importChatFile } from "../src/chatFileImport.ts";
const id = "c".repeat(32);
const job = { id, session: { id: "a".repeat(24) }, state: "running" };
const input = {
  requestId: id,
  space: "chat",
  content: "预算",
  attachments: [{ name: "a.txt", text: "附件原文" }],
};

test("刷新只保存当前会话标识，不把问题、文件和轨迹写入浏览器", (t) => {
  const data = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => data.get(key),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  t.onTestFinished(() => delete globalThis.sessionStorage);
  lastChat("甲", id);
  assert.equal(lastChat("甲"), id);
  assert.equal(lastChat("乙"), undefined);
  assert.deepEqual([...data.values()], [id]);
  lastChat("甲", null);
  assert.equal(data.size, 0);
});
test("启动回执丢失时重试同一请求 ID", async (t) => {
  const sent = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    assert.equal(url, "/api/chat/runs");
    sent.push(JSON.parse(options.body));
    if (sent.length === 1) throw Error("ack lost");
    return Response.json(job);
  });
  assert.deepEqual(await startRun(input, new AbortController().signal), job);
  assert.deepEqual(sent, [input, input]);
});

function client() {
  const listeners = new Set();
  const generation = {
    getSnapshot: () => ({ id: 1 }),
    subscribe: () => () => {},
  };
  const ctx = {
    get: (name) => (name === "connection" ? { generation } : ctx.sessions),
    remote: {
      $on(name, listener) {
        assert.equal(name, "chat/run");
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    sessions: {
      list: { subscribe: () => () => {}, getSnapshot: () => ({ byId: {} }) },
    },
  };
  return {
    host: { current: Promise.resolve(ctx) },
    listeners,
    emit(event) {
      for (const listener of listeners) listener(event);
    },
  };
}

test("离开会话只释放订阅，不发送取消或继续重试", async (t) => {
  const controller = new AbortController();
  const { host, listeners } = client();
  const calls = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url, options) => {
      assert.equal(options.method, undefined);
      assert.equal(url, "/api/chat/runs/" + id + "?trace=1");
      controller.abort();
      return Response.json(job);
    });
  await assert.rejects(
    followRun(
      host,
      job,
      controller.signal,
      () => {},
      () => {},
      () => {},
    ),
    { name: "AbortError" },
  );
  assert.equal(calls.mock.calls.length, 1);
  assert.equal(listeners.size, 0);
});

test("重连合并业务轨迹基线与增量，相同序号只展示一次", async (t) => {
  const { host, emit, listeners } = client();
  const frames = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    for (const seq of [1, 2, 3])
      emit({
        type: "trajectory",
        runId: id,
        seq,
        id: "think",
        thinkingDelta: "思",
      });
    return Response.json({
      ...job,
      trace: { seq: 2, records: [{ id: "think", thinking: "思思" }] },
    });
  });
  const end = await followRun(
    host,
    job,
    new AbortController().signal,
    () => {},
    (frame) => {
      frames.push(frame.seq);
      if (frame.seq === 3)
        emit({ type: "state", job: { ...job, state: "complete" } });
    },
    () => {},
  );
  assert.equal(end.type, "saved");
  assert.deepEqual(frames, [2, 3]);
  assert.equal(listeners.size, 0);
});

test("待发消息按会话增删改，手动恢复只接收新任务回执", async (t) => {
  const queue = chatQueue(job.session.id);
  const path = "/api/chat/runs/queue/" + job.session.id;
  const requestId = newRequestId();
  assert.match(requestId, /^[a-f0-9]{32}$/);
  const first = { id: requestId, content: "第二问" };
  const second = { id: newRequestId(), content: "第三问" };
  const edited = { ...first, content: "第二问，保留换行\n补充" };
  const next = { ...job, id: requestId };
  const calls = [];
  const replies = [[first], [first, second], [edited, second], [edited], next];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, { method = "GET", body }) => {
      calls.push([method, url, body && JSON.parse(body)]);
      return Response.json(replies.shift());
    },
  );
  const message = {
    requestId,
    content: first.content,
    providerId: "first",
    model: "o3",
    reasoningEffort: "high",
  };
  assert.deepEqual(await queue.add(message), [first]);
  const another = {
    requestId: second.id,
    content: second.content,
    providerId: "second",
    model: "deepseek-flash",
  };
  assert.deepEqual(await queue.add(another), [first, second]);
  assert.deepEqual(await queue.edit(edited), [edited, second]);
  assert.deepEqual(await queue.remove(second.id), [edited]);
  assert.deepEqual(await queue.resume(), next);
  assert.deepEqual(calls, [
    ["POST", path, message],
    ["POST", path, another],
    ["POST", path + "/" + first.id, { content: edited.content }],
    ["DELETE", path + "/" + second.id, undefined],
    ["POST", path + "/resume", undefined],
  ]);
});

test("排队回执丢失后消息已被消费，按原请求和会话确认，未受理时保留错误", async (t) => {
  const queue = chatQueue(job.session.id);
  const message = { ...input, providerId: "test", model: "o3" };
  const calls = [];
  let receipt = Response.json({ ...job, state: "complete" });
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, { method, body }) => {
      if (method === "POST") {
        calls.push(JSON.parse(body));
        if (calls.length === 1) throw Error("ack lost");
        return Response.json(
          { error: "当前回复已结束，请直接发送", code: "queue_changed" },
          { status: 409 },
        );
      }
      assert.equal(url, "/api/chat/runs/" + id);
      return receipt;
    },
  );
  await queue.add(message);
  assert.deepEqual(calls, [message, message]);
  receipt = Response.json({ ...job, session: { id: "b".repeat(24) } });
  await assert.rejects(queue.add(message), /当前回复已结束/);
  receipt = Response.json({ error: "未找到" }, { status: 404 });
  await assert.rejects(queue.add(message), /当前回复已结束/);
});

test("仅附件排队沿用原件上传，编辑只提交文字", async (t) => {
  const file = await importChatFile(new File(["原文"], "示例.txt"));
  const input = {
    requestId: id,
    content: "",
    attachments: [file],
    providerId: "test",
    model: "o3",
    reasoningEffort: "high",
  };
  const item = { id, content: "", fileNames: [file.name] };
  const path = "/api/chat/runs/queue/" + job.session.id;
  const queue = chatQueue(job.session.id);
  const fileUpload = {
    async post(request) {
      assert.equal(request.path, path);
      const [size, bytes] = request.headers["X-Chat-Sizes"]
        .split(",")
        .map(Number);
      assert.equal(bytes, 6);
      assert.deepEqual(
        JSON.parse(await request.body.slice(0, size).text()),
        input,
      );
      assert.equal(await request.body.slice(size).text(), "原文");
      return { status: 200, body: JSON.stringify([item]) };
    },
  };
  assert.deepEqual(
    await queue.add(input, { current: Promise.resolve({ fileUpload }) }),
    [item],
  );
  const edited = { ...item, content: "概括一下" };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, { body }) => {
    assert.equal(url, path + "/" + id);
    assert.deepEqual(JSON.parse(body), { content: edited.content });
    return Response.json([edited]);
  });
  assert.deepEqual(await queue.edit(edited), [edited]);
});

test("收到排队任务回执，恢复时上一轮已保存且下一轮无需重复提交", async (t) => {
  const next = { ...job, id: newRequestId() };
  const nextJob = { ...next, content: "第二问", prior: [] };
  const messages = [{ id: job.id, role: "assistant", content: "第一问的回答" }];
  const { host, emit } = client();
  const calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, { method = "GET" }) => {
      calls.push([method, url]);
      if (url.includes("?trace=1")) {
        emit({ type: "state", job: { ...job, state: "complete" }, next });
        return Response.json(job);
      }
      if (url.includes("?session=")) return Response.json(nextJob);
      return Response.json({ session: job.session, messages });
    },
  );
  const end = await followRun(
    host,
    job,
    new AbortController().signal,
    () => {},
    () => {},
    () => {},
  );
  assert.deepEqual(end.next, next);
  const restored = await restoreChatRun(end.next.session.id);
  assert.equal(restored.follow, true);
  assert.deepEqual(restored.job, nextJob);
  assert.deepEqual(restored.loaded.messages, messages);
  assert.deepEqual(calls, [
    ["GET", "/api/chat/runs/" + job.id + "?trace=1"],
    ["GET", "/api/chat/runs?session=" + job.session.id],
    ["GET", "/api/chat/sessions/" + job.session.id],
  ]);
});

test("普通发送的空回执或错误任务不能算受理，三次不明仍保留原请求", async (t) => {
  const sent = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, { body }) => {
    sent.push(JSON.parse(body).requestId);
    if (sent.length === 1) return Response.json({});
    if (sent.length === 2) return new Response(null, { status: 204 });
    return Response.json({ ...job, id: "d".repeat(32) });
  });
  await assert.rejects(
    startRun(input, new AbortController().signal),
    admissionUncertain,
  );
  assert.deepEqual(sent, [id, id, id]);
});

test("原件上传空回执或异常 2xx 用同一请求重试", async () => {
  const attachment = await importChatFile(new File(["附件原文"], "a.txt"));
  const data = { ...input, attachments: [attachment] };
  const sent = [];
  const upload = originalUpload(data, {
    current: Promise.resolve({
      fileUpload: {
        async post({ body, headers }) {
          const size = Number(headers["X-Chat-Sizes"].split(",")[0]);
          sent.push(JSON.parse(await body.slice(0, size).text()).requestId);
          if (sent.length === 1) return { status: 204, body: "" };
          if (sent.length === 2) return { status: 202, body: "{" };
          return { status: 200, body: JSON.stringify(job) };
        },
      },
    }),
  });
  assert.deepEqual(
    await startRun(data, new AbortController().signal, upload),
    job,
  );
  assert.deepEqual(sent, [id, id, id]);
});

test("慢速原件有进度时继续上传，无进度超时只中止本次尝试", async (t) => {
  const attachment = await importChatFile(new File(["附件原文"], "a.txt"));
  const data = { ...input, attachments: [attachment] };
  const caller = new AbortController();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const attempts = [];
  const upload = originalUpload(data, {
    current: Promise.resolve({
      fileUpload: {
        async post(request) {
          attempts.push(request);
          if (attempts.length === 1) {
            const { signal } = request;
            return new Promise((_, reject) => {
              signal.addEventListener("abort", () => reject(signal.reason), {
                once: true,
              });
            });
          }
          return { status: 200, body: JSON.stringify(job) };
        },
      },
    }),
  });
  const result = startRun(data, caller.signal, upload);
  await new Promise(setImmediate);
  const first = attempts[0];
  vi.advanceTimersByTime(25_000);
  first.onProgress({ loaded: 1 });
  vi.advanceTimersByTime(25_000);
  assert.equal(first.signal.aborted, false);
  vi.advanceTimersByTime(5_000);
  assert.equal(first.signal.aborted, true);
  assert.equal(caller.signal.aborted, false);
  await new Promise(setImmediate);
  vi.advanceTimersByTime(400);
  assert.deepEqual(await result, job);
  vi.advanceTimersByTime(60_000);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1].signal.aborted, false);
});

test("原件上传断网和网关返回 HTML 时，以同一请求和完整文件重试", async () => {
  const attachment = await importChatFile(new File(["附件原文"], "a.txt"));
  const data = { ...input, attachments: [attachment] };
  const sent = [];
  const upload = originalUpload(data, {
    current: Promise.resolve({
      fileUpload: {
        async post({ body, headers }) {
          sent.push({ body, sizes: headers["X-Chat-Sizes"] });
          if (sent.length === 1)
            throw new Error("background upload transport failed");
          if (sent.length === 2)
            return { status: 502, body: "<html>Bad Gateway</html>" };
          return { status: 200, body: JSON.stringify(job) };
        },
      },
    }),
  });
  assert.deepEqual(
    await startRun(data, new AbortController().signal, upload),
    job,
  );
  assert.equal(sent.length, 3);
  for (const { body, sizes } of sent) {
    const [manifest, file] = sizes.split(",").map(Number);
    assert.deepEqual(JSON.parse(await body.slice(0, manifest).text()), data);
    assert.equal(body.size, manifest + file);
    assert.equal(await body.slice(manifest).text(), "附件原文");
  }
});

test("原件受理结果不明时允许重试，明确拒绝或取消后停止", async (t) => {
  const logs = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => logs.push(entry));
  const attachment = await importChatFile(new File(["附件原文"], "a.txt"));
  const data = { ...input, attachments: [attachment] };
  const controller = new AbortController();
  let calls = 0;
  const upload = originalUpload(data, {
    current: Promise.resolve({
      fileUpload: {
        async post() {
          calls++;
          if (calls === 1) return { status: 200, body: "{" };
          if (calls === 2)
            return { status: 413, body: "Too large a.txt 附件原文" };
          controller.abort();
          throw new Error("aborted");
        },
      },
    }),
  });
  await assert.rejects(upload(controller.signal), admissionUncertain);
  await assert.rejects(startRun(data, controller.signal, upload), {
    status: 413,
  });
  assert.equal(calls, 2);
  await assert.rejects(startRun(data, controller.signal, upload), {
    name: "AbortError",
  });
  assert.equal(calls, 3);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].upstreamStatus, 413);
  assert.equal(logs[0].upstreamBody, "Too large [REDACTED] [REDACTED]");
  assert.equal(logs[0].causeType, "SyntaxError");
  assert.doesNotMatch(JSON.stringify(logs), /a\.txt|附件原文/);
});

test("运行中业务快照短暂断网后重新读取，不重复发送问题", async (t) => {
  const { host, listeners } = client();
  const calls = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url, options) => {
      assert.equal(options.method, undefined);
      // Vitest 在调用实现前先记录本次调用，因此首次调用时长度为 1。
      if (calls.mock.calls.length === 1) throw Error("offline");
      return Response.json({ ...job, state: "complete" });
    });
  const end = await followRun(
    host,
    job,
    new AbortController().signal,
    () => {},
    () => {},
    () => {},
  );
  assert.equal(end.type, "saved");
  assert.equal(calls.mock.calls.length, 2);
  assert.equal(listeners.size, 0);
});
