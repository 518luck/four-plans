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

async function setup(t, respond, protocol = "openai") {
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
    protocol,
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

test("文件首轮只发清单，DSH 调用工具查关键词、按行读取，续聊可列出和读取历史附件", async (t) => {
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

test("同一条消息可以连续读取四段附件，模型收到全部结果后回答并保存", async (t) => {
  let path;
  const { f, calls, send } = await setup(t, (body, n) => {
    if (n === 1)
      path = JSON.parse(body.messages.at(-1).content.split("附件清单：")[1])[0]
        .path;
    if (n <= 4) return { name: "read", args: { path, offset: n, limit: 1 } };
  });
  const { session } = await send({
    attachments: [{ name: "清单.txt", text: "春\n夏\n秋\n冬" }],
  });
  assert.doesNotMatch(calls[0].messages[0].content, /最多调用 3 次/);
  assert.deepEqual(
    calls.map((body) => body.tool_choice),
    Array(5).fill("auto"),
  );
  assert.deepEqual(
    calls
      .at(-1)
      .messages.filter((m) => m.role === "tool")
      .map((m) => m.content.split("\n")[0]),
    ["1: 春", "2: 夏", "3: 秋", "4: 冬"],
  );
  const detail = await (await f.send("GET", chat(session.id))).json();
  assert.equal(detail.messages.at(-1).content, "完成");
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
  const disabled = await send({ attachments: files }, 400);
  assert.match(disabled.error, /更多 → 系统 → 工具/);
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

const png = {
  mimeType: "image/png",
  data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL+kAAAAASUVORK5CYII=",
};
const imageFile = { name: "截图.png", text: "", images: [png] };
const pdfFile = {
  name: "报表.pdf",
  text: "第 1 页\n预算 800\n第 2 页\n数据来源",
  images: [png, png],
};

test("图片随提问直发，追问通过 read 取回，原图不进入历史消息、轨迹或其他会话", async (t) => {
  let path;
  const { f, send, calls } = await setup(t, (_, n) =>
    n === 2 || n === 4 ? { name: "read", args: { path } } : undefined,
  );
  const { session, userMessage } = await send({ attachments: [imageFile] });
  path = userMessage.attachments[0].path;
  const url = chat(session.id) + "/attachments/" + path + "/pages/1";
  const raw = await f.send("GET", url);
  assert.equal(raw.headers.get("content-type"), "image/png");
  assert.equal(
    Buffer.from(await raw.arrayBuffer()).toString("base64"),
    png.data,
  );
  assert.equal(
    calls[0].messages.at(-1).content[1].image_url.url,
    "data:image/png;base64," + png.data,
  );
  await send({ sessionId: session.id, content: "再看上张图" });
  assert.ok(!JSON.stringify(calls[1]).includes(png.data));
  assert.ok(JSON.stringify(calls[2]).includes(png.data));
  for (const suffix of ["", "/trajectory"]) {
    const res = await f.send("GET", chat(session.id) + suffix);
    assert.equal(res.status, 200);
    assert.ok(!(await res.text()).includes(png.data));
  }
  const other = await send({ attachments: [files[0]] });
  assert.ok(!JSON.stringify(calls[4]).includes(png.data));
  assert.equal(
    (await f.send("GET", url.replace(session.id, other.session.id))).status,
    404,
  );
  assert.equal((await f.send("DELETE", chat(session.id))).status, 204);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) FROM ai_chat_attachment_images")
      .first("count(*)"),
    0,
  );
});

test("PDF 首轮只发清单，搜索文字后指定页码才会发图，页码越界不返回图片", async (t) => {
  let path;
  const { calls, send, f } = await setup(t, (body, n) => {
    if (n === 1) {
      path = JSON.parse(body.messages.at(-1).content.split("附件清单：")[1])[0]
        .path;
      return { name: "grep", args: { path, pattern: "预算" } };
    }
    if (n === 2 || n === 5) return { name: "read", args: { path, page: 2 } };
    if (n === 4) return { name: "read", args: { path, page: 3 } };
  });
  const { session, userMessage } = await send({ attachments: [pdfFile] });
  assert.equal(userMessage.attachments[0].pages, 2);
  assert.doesNotMatch(JSON.stringify(calls[0]), /预算 800|数据来源|iVBOR/);
  assert.equal(calls[1].messages.at(-1).content, "2: 预算 800");
  assert.equal(JSON.stringify(calls[2]).split(png.data).length, 2);
  const url = chat(session.id) + "/attachments/" + path + "/pages/";
  assert.equal((await f.send("GET", url + "3")).status, 404);
  await send({ sessionId: session.id });
  assert.match(JSON.stringify(calls[4]), /没有该图片或页码/);
  assert.ok(!JSON.stringify(calls[4]).includes(png.data));
  assert.ok(JSON.stringify(calls[5]).includes(png.data));
});

test("图片直传独立于附件工具，不支持图像时保留错误，不会无图重试", async (t) => {
  const { f, send, calls } = await setup(t, (_, n) =>
    n === 2
      ? Response.json(
          { error: { message: "images are not supported" } },
          { status: 400 },
        )
      : undefined,
  );
  for (const name of ["read", "grep", "ls"])
    assert.equal(
      (await f.send("PATCH", tools, { name, mode: "off" })).status,
      200,
    );
  await send({ attachments: [imageFile], content: "" });
  assert.equal(calls[0].tools, undefined);
  assert.equal(calls[0].tool_choice, undefined);
  assert.ok(JSON.stringify(calls[0]).includes(png.data));
  const failure = await send({ attachments: [imageFile] }, 400);
  assert.match(failure.error, /图片/);
  await send(
    {
      attachments: [
        { ...imageFile, images: [{ ...png, data: btoa("wrong") }] },
      ],
    },
    400,
  );
  assert.equal(calls.length, 2);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) FROM ai_chat_attachment_images")
      .first("count(*)"),
    1,
  );
});

test("适配器目录标注为纯文本的模型在联网前拒绝图片", async (t) => {
  const { f, send, calls } = await setup(t);
  const model = "deepseek-v4-pro";
  const result = await f.send("PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试",
    protocol: "openai",
    baseUrl: "https://api.deepseek.com",
    apiKey: "fixture-key",
    defaultModel: model,
  });
  assert.equal(result.status, 200, await result.text());
  const res = await send({ attachments: [imageFile], model }, 400);
  assert.match(res.error, /不支持图片/);
  assert.equal(calls.length, 0);
});

test("表格只返回指定工作表及单元格范围", async (t) => {
  const { send, calls } = await setup(t, (body, n) => {
    if (n !== 1) return;
    const [{ path }] = JSON.parse(
      body.messages.at(-1).content.split("附件清单：")[1],
    );
    return { name: "read", args: { path, sheet: "五月", range: "B2:AA3" } };
  });
  await send({
    attachments: [
      {
        name: "明细.xlsx",
        text: "工作表：四月\n2\tB=旧值\n工作表：五月\n1\tA=月份\n2\tA=隐藏\tB=260\tZ=330\tAA=310\tAB=隐藏\n3\tB=445\n4\tB=隐藏\n工作表：六月\n2\tB=隐藏",
      },
    ],
  });
  const result = calls[1].messages.at(-1).content;
  assert.match(result, /B=260\tZ=330\tAA=310/);
  assert.match(result, /B=445/);
  assert.doesNotMatch(result, /隐藏|旧值|月份/);
});

test("供应商拒绝工具后 DSH 仍然携带本轮图片重试", async (t) => {
  const { calls, send } = await setup(t, (_, n) =>
    n === 1
      ? Response.json(
          { error: { message: "Tool calling is not supported" } },
          { status: 400 },
        )
      : undefined,
  );
  await send({ attachments: [imageFile] });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].tools, undefined);
  assert.ok(JSON.stringify(calls[1]).includes(png.data));
});

test("Anthropic 协议以图片块发送附件，图片不写入文本提示", async (t) => {
  const { calls, send } = await setup(
    t,
    (body) => {
      const events = [
        {
          type: "message_start",
          message: {
            id: "reply",
            model: body.model,
            usage: { input_tokens: 1, output_tokens: 0 },
          },
        },
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "text", text: "已看图" },
        },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn" } },
        { type: "message_stop" },
      ];
      return new Response(
        events
          .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
          .join(""),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
    "anthropic",
  );
  await send({ attachments: [imageFile] });
  const [prompt, image] = calls[0].messages.at(-1).content;
  assert.ok(!prompt.text.includes(png.data));
  assert.deepEqual(image, {
    type: "image",
    source: { type: "base64", media_type: "image/png", data: png.data },
  });
});
