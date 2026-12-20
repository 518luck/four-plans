import assert from "node:assert/strict";
import { test } from "node:test";
import { followRun, startRun, lastChat } from "../src/chatRuns.ts";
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
