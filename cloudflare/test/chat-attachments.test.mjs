import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";
import { completion, disableChatTitles, chatEvents } from "./chat-fixture.mjs";

const binding = {
  providerId: "fixture",
  model: "fixture-model",
  includeContext: false,
};
const route = "/api/chat/send";
const chat = (id) => "/api/chat/sessions/" + id;
const tools = "/api/chat/tools";
const files = [
  {
    name: "记录.txt",
    text: "保密前言\r\n周五预算 800\n后续内容\n" + "正文".repeat(25000),
  },
];

async function setup(t, respond) {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (req) => {
      const body = await req.json();
      calls.push(body);
      const next = respond?.(body, calls.length);
      if (next instanceof Response) return next;
      return completion("完成", body, next ? [next] : []);
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const provider = await f.send("PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试",
    protocol: "openai",
    baseUrl: "https://chat.local.test",
    apiKey: "fixture-key",
    defaultModel: binding.model,
  });
  assert.equal(provider.status, 200, await provider.text());
  async function send(extra, status = 200) {
    const res = await f.send("POST", route, {
      ...binding,
      content: "请查预算",
      ...extra,
    });
    assert.equal(res.status, status, await res.clone().text());
    return res.json();
  }
  return { f, calls, send };
}

test("文件首轮只发清单，Pi 查关键词、按行读取，续聊可列出和读取历史附件", async (t) => {
  let path;
  const { f, calls, send } = await setup(t, (body, n) => {
    if (n === 1) {
      path = JSON.parse(body.messages.at(-1).content.split("附件清单：")[1])[0]
        .path;
      return { name: "grep", args: { path, pattern: "预算" } };
    }
    if (n === 2) return { name: "read", args: { path, offset: 3, limit: 1 } };
    if (n === 4) return { name: "ls", args: {} };
    if (n === 5) return { name: "read", args: { path, offset: 4 } };
  });
  const { session, userMessage } = await send({ attachments: files });
  assert.deepEqual(
    calls[0].tools.map(({ function: fn }) => fn.name),
    ["ls", "grep", "read"],
  );
  assert.doesNotMatch(JSON.stringify(calls[0]), /保密前言|周五|后续内容|正文/);
  assert.equal(calls[1].messages.at(-1).content, "2: 周五预算 800");
  assert.match(calls[2].messages.at(-1).content, /3: 后续内容/);
  assert.doesNotMatch(JSON.stringify(calls[2]), /保密前言|正文/);
  const detail = await (await f.send("GET", chat(session.id))).json();
  assert.deepEqual(detail.messages[0], userMessage);
  assert.equal(userMessage.attachments[0].lines, 4);
  assert.doesNotMatch(JSON.stringify(detail), /保密前言/);
  const url = chat(session.id) + "/attachments/" + path;
  assert.deepEqual(await (await f.send("GET", url)).json(), files[0]);
  await send({ sessionId: session.id, content: "最后一行呢" });
  assert.doesNotMatch(JSON.stringify(calls[3]), /周五预算|后续内容|保密前言/);
  assert.deepEqual(
    JSON.parse(calls[4].messages.at(-1).content).files,
    userMessage.attachments,
  );
  assert.match(
    calls[5].messages.at(-1).content,
    /正文.*\n继续读取 offset=4, column=\d+/,
  );
  assert.ok(calls[5].messages.at(-1).content.length < 4000);
  assert.equal((await f.send("DELETE", chat(session.id))).status, 204);
  assert.equal((await f.send("GET", url)).status, 404);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) FROM ai_chat_attachments")
      .first("count(*)"),
    0,
  );
});

test("附件只属于本会话，独立开关生效，流式多云对话支持仅附件发送", async (t) => {
  let foreign;
  const { f, calls, send } = await setup(t, (_, n) =>
    n === 2 ? { name: "read", args: { path: foreign } } : undefined,
  );
  const first = await send({ attachments: files });
  foreign = first.userMessage.attachments[0].path;
  const set = async (name) =>
    assert.equal(
      (await f.send("PATCH", tools, { name, mode: "off" })).status,
      200,
    );
  await set("grep");
  const response = await f.send(
    "POST",
    route,
    {
      ...binding,
      space: "mascot",
      content: "",
      attachments: [{ name: "今日.md", text: "今天" }],
    },
    { Accept: "application/x-ndjson" },
  );
  let last;
  for await (const frame of chatEvents(response)) last = frame;
  assert.equal(last.type, "done", JSON.stringify(last));
  assert.deepEqual(
    calls[1].tools.map((t) => t.function.name),
    ["ls", "read"],
  );
  assert.doesNotMatch(JSON.stringify(calls[2]), /保密前言/);
  assert.match(calls[2].messages.at(-1).content, /当前会话中没有该附件/);
  const daily = await (
    await f.send("GET", "/api/assistant/conversation")
  ).json();
  assert.deepEqual(daily.messages[0], last.result.userMessage);
  const url = chat("mascot") + "/attachments/";
  assert.equal((await f.send("GET", url + foreign)).status, 404);
  assert.equal(
    (
      await (
        await f.send("GET", url + daily.messages[0].attachments[0].path)
      ).json()
    ).text,
    "今天",
  );
  await set("read");
  await send({ attachments: files }, 400);
  await set("ls");
  await send({ sessionId: first.session.id });
  assert.equal(calls.at(-1).tools, undefined);
});

test("不支持工具、无效附件和取消发送不会保存文件", async (t) => {
  const { f, send, calls } = await setup(t, () =>
    Response.json(
      { error: { message: "Tool calling is not supported" } },
      { status: 400 },
    ),
  );
  for (const attachments of [
    [{ name: "a.txt", text: " " }],
    [{ name: "a.txt", text: "x".repeat(524289) }],
    [{ name: "../a.txt", text: "a" }],
    Array(5).fill(files[0]),
    [{ name: "x.png", text: "x" }],
  ])
    await send({ attachments }, 400);
  const requestId = "e".repeat(32);
  assert.equal((await f.send("DELETE", route + "/" + requestId)).status, 204);
  await send({ requestId, attachments: files }, 499);
  assert.equal(calls.length, 0);
  const result = await send({ attachments: files }, 400);
  assert.match(result.error, /不支持附件工具/);
  assert.equal(calls.length, 1);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) FROM ai_chat_attachments")
      .first("count(*)"),
    0,
  );
});
