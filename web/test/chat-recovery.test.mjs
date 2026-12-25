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
      return Response.json({ id });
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

test("原件上传断网和网关返回 HTML 时，以同一请求和完整文件重试", async () => {
  const attachment = await importChatFile(new File(["附件原文"], "a.txt"));
  const data = { ...input, attachments: [attachment] };
  const sent = [];
  const job = { id, session: { id: "a".repeat(24) }, state: "running" };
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
