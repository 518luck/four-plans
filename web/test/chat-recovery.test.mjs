import assert from "node:assert/strict";
import { test } from "node:test";
import {
  admissionUncertain,
  followRun,
  startRun,
  lastChat,
} from "../src/chatRuns.ts";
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
  t.after(() => delete globalThis.sessionStorage);
  lastChat("甲", id);
  assert.equal(lastChat("甲"), id);
  assert.equal(lastChat("乙"), undefined);
  assert.deepEqual([...data.values()], [id]);
  lastChat("甲", null);
  assert.equal(data.size, 0);
});
test("启动回执丢失时重试同一请求 ID；订阅断流只读取未收到的完整帧", async (t) => {
  const sent = [],
    urls = [],
    items = [],
    states = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options.method === "POST") {
      sent.push(JSON.parse(options.body));
      if (sent.length === 1) throw Error("ack lost");
      return Response.json(job);
    }
    urls.push(url);
    if (urls.length === 1)
      return new Response(
        '{"type":"delta","text":"甲"}\n{"type":"trajectory","seq":1}\n{"type":"del',
      );
    return new Response('{"type":"delta","text":"乙"}\n{"type":"saved"}\n');
  });
  const controller = new AbortController();
  await startRun(input, controller.signal);
  const result = await followRun(
    id,
    controller.signal,
    (text) => items.push(text),
    (frame) => items.push(frame.seq),
    (status) => states.push(status),
  );
  assert.deepEqual(sent, [input, input]);
  assert.deepEqual(
    urls,
    [0, 2].map((n) => "/api/chat/runs/" + id + "/stream?after=" + n),
  );
  assert.deepEqual(items, ["甲", 1, "乙"]);
  assert.deepEqual(states, [false, true, false]);
  assert.equal(result.type, "saved");
});
test("离开会话只断开订阅，不发送取消，也不继续重连", async (t) => {
  const controller = new AbortController();
  const calls = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response('{"type":"delta","text":"正文"}\n'),
  );
  await assert.rejects(
    followRun(
      id,
      controller.signal,
      () => controller.abort(),
      () => {},
      () => {},
    ),
    { name: "AbortError" },
  );
  assert.equal(calls.mock.callCount(), 1);
});

test("普通发送的空回执或错误任务不能算受理，三次不明仍保留原请求", async (t) => {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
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

async function inputWithOriginal() {
  const attachment = await importChatFile(new File(["附件原文"], "a.txt"));
  return { ...input, attachments: [attachment] };
}

test("原件上传空回执或异常 2xx 用同一请求重试", async () => {
  const data = await inputWithOriginal();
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

test("上传服务还在加载时，停止等待立即生效，迟到的服务不能补发", async (t) => {
  const data = await inputWithOriginal();
  const ready = Promise.withResolvers();
  const post = t.mock.fn();
  const upload = originalUpload(data, { current: ready.promise });
  const caller = new AbortController();
  const result = startRun(data, caller.signal, upload);
  caller.abort();
  await assert.rejects(Promise.race([result, new Promise(setImmediate)]), {
    name: "AbortError",
  });
  ready.resolve({ fileUpload: { post } });
  await new Promise(setImmediate);
  assert.equal(post.mock.callCount(), 0);
});

test("等待上传服务也计入无进度超时，只有下一次尝试能发送原件", async (t) => {
  const data = await inputWithOriginal();
  const ready = Promise.withResolvers();
  const post = t.mock.fn(async () => ({
    status: 200,
    body: JSON.stringify(job),
  }));
  const upload = originalUpload(data, { current: ready.promise });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const result = startRun(data, new AbortController().signal, upload);
  t.mock.timers.tick(30_000);
  await new Promise(setImmediate);
  ready.resolve({ fileUpload: { post } });
  await new Promise(setImmediate);
  assert.equal(post.mock.callCount(), 0);
  t.mock.timers.tick(400);
  assert.deepEqual(await result, job);
  assert.equal(post.mock.callCount(), 1);
});

test("慢速原件有进度时继续上传，无进度超时只中止本次尝试", async (t) => {
  const data = await inputWithOriginal();
  const caller = new AbortController();
  t.mock.timers.enable({ apis: ["setTimeout"] });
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
  t.mock.timers.tick(25_000);
  first.onProgress({ loaded: 1 });
  t.mock.timers.tick(25_000);
  assert.equal(first.signal.aborted, false);
  t.mock.timers.tick(5_000);
  assert.equal(first.signal.aborted, true);
  assert.equal(caller.signal.aborted, false);
  await new Promise(setImmediate);
  t.mock.timers.tick(400);
  assert.deepEqual(await result, job);
  t.mock.timers.tick(60_000);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1].signal.aborted, false);
});

test("原件上传断网和网关返回 HTML 时，以同一请求和完整文件重试", async () => {
  const data = await inputWithOriginal();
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

test("原件受理结果不明时允许重试，明确拒绝或取消后停止", async () => {
  const data = await inputWithOriginal();
  const controller = new AbortController();
  let calls = 0;
  const upload = originalUpload(data, {
    current: Promise.resolve({
      fileUpload: {
        async post() {
          calls++;
          if (calls === 1) return { status: 200, body: "{" };
          if (calls === 2) return { status: 413, body: "Too large" };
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
});
