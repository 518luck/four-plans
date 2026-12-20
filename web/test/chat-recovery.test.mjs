import assert from "node:assert/strict";
import { test } from "node:test";
import {
  saveChatSnapshot,
  takeChatSnapshot,
  streamChat,
} from "../src/chatRecovery.ts";

const input = {
  space: "chat",
  requestId: "b".repeat(32),
  content: "生成预算表",
  attachments: [{ name: "资料.txt", text: "附件原文" }],
};

test("按用户恢复本标签页的未完成回复，不把附件写入存储", (t) => {
  const data = new Map();
  globalThis.sessionStorage = {
    setItem: (k, v) => data.set(k, v),
    getItem: (k) => data.get(k),
    removeItem: (k) => data.delete(k),
  };
  t.after(() => delete globalThis.sessionStorage);
  saveChatSnapshot("甲", {
    input,
    hadFiles: true,
    startedAt: 123,
    reply: "已生成",
  });
  assert.equal(takeChatSnapshot("乙"), undefined);
  const saved = takeChatSnapshot("甲");
  assert.equal(saved.input.attachments, undefined);
  assert.equal(saved.input.content, input.content);
  assert.equal(saved.reply, "已生成");
  assert.equal(saved.hadFiles, true);
  assert.equal(takeChatSnapshot("甲"), undefined);
});

test("刷新只重接原任务，未找到时不发请求，找到时补齐原进度再接收新内容", async (t) => {
  const ports = [];
  const scope = new EventTarget();
  globalThis.self = scope;
  scope.close = () => {};
  globalThis.SharedWorker = class {
    constructor(url, options) {
      assert.equal(options.name, input.requestId);
      const { port1, port2 } = new MessageChannel();
      this.port = port1;
      ports.push(port1, port2);
      scope.dispatchEvent(
        Object.assign(new Event("connect"), { ports: [port2] }),
      );
    }
  };
  t.after(() => {
    for (const port of ports) port.close();
    delete globalThis.self;
    delete globalThis.SharedWorker;
  });
  const stream = new TransformStream();
  const writer = stream.writable.getWriter();
  const emit = (frame) =>
    writer.write(new TextEncoder().encode(JSON.stringify(frame) + "\n"));
  const post = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(stream.readable),
  );
  await import("../src/chatSend.worker.ts");
  const open = (onDelta, onTrace, resume) =>
    streamChat(input, new AbortController().signal, onDelta, onTrace, resume);
  await assert.rejects(
    open(null, null, () => {}),
    { code: "stream_missing" },
  );
  assert.equal(post.mock.callCount(), 0);
  const first = Promise.withResolvers();
  void open(first.resolve, () => {});
  await emit({ type: "trajectory", seq: 1, runId: input.requestId });
  await emit({ type: "delta", text: "开头" });
  assert.equal(await first.promise, "开头");
  ports[2].close();
  await emit({ type: "delta", text: "刷新期间" });
  const seen = [];
  const resumed = open(
    (text) => seen.push(text),
    (frame) => seen.push(frame.seq),
    (files) => assert.deepEqual(files, input.attachments),
  );
  await emit({ type: "delta", text: "结尾" });
  await emit({ type: "done", result: { ok: true } });
  assert.deepEqual(await resumed, { ok: true });
  assert.deepEqual(seen, [1, "开头", "刷新期间", "结尾"]);
  assert.equal(post.mock.callCount(), 1);
});
