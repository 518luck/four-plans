import assert from "node:assert/strict";
import { test } from "vitest";
import { CHAT_DOC_MAX_BYTES, CHAT_DOC_MAX_TITLE } from "../../shared/chatDocs";
import { completion } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";

const sessionId = "a".repeat(24);
const session = "/api/chat/sessions/" + sessionId;
const docs = session + "/docs";
// Y.encodeStateAsUpdate for an empty document and a document containing 正文.
const blank = { title: "", data: "AAA=" };
const draft = { title: "演讲稿", data: "AQHB54HXCgAEAQR0ZXh0Buato+aWhwA=" };
const edit = {
  instruction: "写一个开场白",
  text: "",
  selection: "",
  before: "",
  after: "",
};
const provider = {
  id: "fixture",
  name: "测试",
  protocol: "openai",
  baseUrl: "https://fixture.test/v1",
  apiKey: "test-key",
  defaultModel: "other-model",
  models: [{ id: "doc-model" }],
};

async function addSession(f, id = sessionId, space = "chat", user = 1) {
  await f.db
    .prepare(
      `INSERT INTO ai_chat_sessions(id, title, provider_id, model, space, user_id, created_at, updated_at)
       VALUES (?, '示例', 'fixture', 'doc-model', ?, ?, '2026', '2026')`,
    )
    .bind(id, space, user)
    .run();
}

async function json(f, method, path, data, status = 200) {
  const response = await f.send(method, path, data);
  if (response.status !== status)
    assert.fail(
      `${method} ${path} -> ${response.status}: ${await response.text()}`,
    );
  if (status !== 204) return response.json();
}

test("旧会话升级后创建、保存和重新打开文档，冲突不覆盖，删除会话级联删除版本", async (t) => {
  const f = await fixture(t, {}, 71);
  await f.setup();
  await addSession(f);
  await f.migrateTo();
  assert.deepEqual(await json(f, "GET", docs), []);
  const created = await json(f, "POST", docs, blank, 201);
  const path = docs + "/" + created.id;
  assert.match(created.id, /^[a-f0-9]{24}$/);
  assert.equal(created.revision, 1);
  assert.deepEqual(await json(f, "GET", path), created);
  const versions = path + "/versions";
  assert.deepEqual(await json(f, "GET", versions), []);
  const second = await json(f, "POST", docs, draft, 201);
  await f.now("2026-10-13T02:00:00Z");
  const saved = await json(f, "PUT", path, { ...draft, revision: 1 });
  assert.deepEqual(saved, {
    ...draft,
    id: created.id,
    revision: 2,
    updatedAt: "2026-10-13T02:00:00.000Z",
  });
  const stale = await json(f, "PUT", path, { ...blank, revision: 1 }, 409);
  assert.equal(stale.code, "conflict");
  assert.deepEqual(await json(f, "GET", path), saved);
  const summary = ({ id, title, revision, updatedAt }) => ({
    id,
    title,
    revision,
    updatedAt,
  });
  assert.deepEqual(await json(f, "GET", docs), [
    summary(saved),
    summary(second),
  ]);
  assert.deepEqual(await json(f, "GET", versions), [summary(created)]);
  assert.deepEqual(await json(f, "GET", versions + "/1"), created);
  await json(f, "GET", versions + "/2", undefined, 404);
  await json(f, "DELETE", session, undefined, 204);
  await json(f, "GET", path, undefined, 404);
  for (const table of ["ai_chat_docs", "ai_chat_doc_versions"])
    assert.equal(
      await f.db.prepare(`SELECT count(*) AS n FROM ${table}`).first("n"),
      0,
    );
});

test("新库中文档按账号、空间、会话隔离，历史只保留最近 20 个旧版本", async (t) => {
  const f = await fixture(t);
  await json(f, "GET", docs, undefined, 401);
  await f.setup();
  await json(f, "POST", docs, draft, 404);
  await addSession(f);
  await addSession(f, "b".repeat(24));
  await addSession(f, "c".repeat(24), "mascot");
  await addSession(f, "d".repeat(24), "chat", 2);
  for (const prefix of ["c", "d"])
    await json(
      f,
      "POST",
      docs.replace(sessionId, prefix.repeat(24)),
      draft,
      404,
    );
  const created = await json(f, "POST", docs, blank, 201);
  const path = docs + "/" + created.id;
  for (let revision = 1; revision <= 21; revision++)
    await json(f, "PUT", path, { ...draft, title: String(revision), revision });
  const history = await json(f, "GET", path + "/versions");
  assert.deepEqual(
    history.map((doc) => doc.revision),
    Array.from({ length: 20 }, (_, i) => 21 - i),
  );
  await json(f, "GET", path + "/versions/1", undefined, 404);
  const other = path.replace(sessionId, "b".repeat(24));
  for (const suffix of ["", "/versions", "/versions/2"])
    await json(f, "GET", other + suffix, undefined, 404);
  await json(f, "PUT", other, { ...draft, revision: 22 }, 404);
  await json(f, "POST", other + "/ask", edit, 404);
});

test("校验快照、标题、版本和解码后大小，最大文档可完整读取", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await addSession(f);
  for (const data of ["", "!", "AA A=", 42])
    await json(f, "POST", docs, { ...draft, data }, 400);
  await json(
    f,
    "POST",
    docs,
    { ...draft, title: "字".repeat(CHAT_DOC_MAX_TITLE + 1) },
    400,
  );
  const data = Buffer.alloc(CHAT_DOC_MAX_BYTES).toString("base64");
  const { id } = await json(f, "POST", docs, { ...draft, data }, 201);
  const path = docs + "/" + id;
  await json(f, "PUT", path, draft, 400);
  await json(
    f,
    "PUT",
    path,
    {
      ...draft,
      revision: 1,
      data: Buffer.alloc(CHAT_DOC_MAX_BYTES + 1).toString("base64"),
    },
    413,
  );
  assert.equal((await json(f, "GET", path)).data, data);
});

test("文档图片复用聊天图片校验，不写入聊天记录，保存历史后仍可读取且只属于本篇文档", async (t) => {
  const f = await fixture(t);
  await f.setup();
  await addSession(f);
  const image = {
    mimeType: "image/png",
    data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL+kAAAAASUVORK5CYII=",
  };
  const file = { name: "截图.png", text: "", images: [image] };
  const doc = await json(f, "POST", docs, blank, 201);
  const second = await json(f, "POST", docs, blank, 201);
  const path = docs + "/" + doc.id;
  const images = path + "/images";
  await json(f, "POST", images, { name: "备注.txt", text: "文字" }, 400);
  await json(
    f,
    "POST",
    images,
    {
      ...file,
      images: [{ ...image, data: "AAA=" }],
    },
    400,
  );
  const uploaded = await json(f, "POST", images, file, 201);
  assert.ok(uploaded.url.startsWith(images + "/"));
  assert.equal(uploaded.name, file.name);
  assert.equal(uploaded.mime, image.mimeType);
  assert.equal(uploaded.size, Buffer.from(image.data, "base64").length);
  await json(f, "PUT", path, { ...draft, revision: 1 });
  const result = await f.send("GET", uploaded.url);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("Content-Type"), image.mimeType);
  assert.match(result.headers.get("Cache-Control"), /no-store/);
  assert.equal(
    Buffer.from(await result.arrayBuffer()).toString("base64"),
    image.data,
  );
  await json(f, "GET", uploaded.url.replace(doc.id, second.id), undefined, 404);
  assert.deepEqual((await json(f, "GET", session)).messages, []);
  await json(f, "DELETE", session, undefined, 204);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) AS n FROM ai_chat_doc_images")
      .first("n"),
    0,
  );
});

test("询问按会话模型生成正文、修改全文或选区，截断不返回片段，不自动保存或追加主对话", async (t) => {
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      calls.push(body);
      if (calls.length !== 4) return completion("**大家好！**", body);
      return Response.json({
        choices: [
          { message: { content: "只写了半句" }, finish_reason: "length" },
        ],
      });
    },
  });
  await f.setup();
  await addSession(f);
  const created = await json(f, "POST", docs, blank, 201);
  const path = docs + "/" + created.id;
  const ask = path + "/ask";
  await json(f, "POST", ask, edit, 400);
  await json(f, "PUT", "/api/settings/llm-providers", provider);
  await json(f, "POST", ask, { ...edit, instruction: " " }, 400);
  await json(f, "POST", ask, { ...edit, before: "字".repeat(4001) }, 400);
  const whole = { ...edit, instruction: "润色", text: "大家早上好" };
  const selected = { ...whole, selection: "早上", before: "大家", after: "好" };
  for (const request of [edit, whole, selected])
    assert.deepEqual(await json(f, "POST", ask, request), {
      text: "**大家好！**",
    });
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.model, "doc-model");
    assert.equal(call.tools, undefined);
    assert.equal(call.messages.length, 2);
  }
  assert.match(calls[0].messages[0].content, /撰写/);
  assert.match(calls[1].messages[0].content, /完整文档/);
  assert.deepEqual(JSON.parse(calls[2].messages[1].content), {
    instruction: "润色",
    selection: "早上",
    before: "大家",
    after: "好",
  });
  const truncated = await json(f, "POST", ask, whole, 400);
  assert.equal(truncated.code, "ai_failed");
  assert.deepEqual(await json(f, "GET", path), created);
  assert.deepEqual((await json(f, "GET", session)).messages, []);
});

test("长文改写的输出不超过模型剩余窗口，超出输入预算时不请求模型", async (t) => {
  const limits = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      limits.push(body.max_tokens);
      return completion("摘要", body);
    },
  });
  await f.setup();
  await addSession(f);
  const contextWindow = 96_000;
  await json(f, "PUT", "/api/settings/llm-providers", {
    ...provider,
    models: [{ id: "doc-model", contextWindow, maxOutputTokens: 24_000 }],
  });
  const { id } = await json(f, "POST", docs, blank, 201);
  const ask = docs + "/" + id + "/ask";
  const text = "稿".repeat(76_000);
  await json(f, "POST", ask, { ...edit, text });
  assert.ok(
    limits[0] > 0 && limits[0] < contextWindow - text.length,
    `输入 ${text.length} 字时申请了 ${limits[0]} 个输出 token`,
  );
  await json(
    f,
    "POST",
    ask,
    { ...edit, text: "稿".repeat(contextWindow) },
    413,
  );
  assert.equal(limits.length, 1);
});

test("文档询问失败只记录一次上游原因，日志不回显指令、正文和密钥", async (t) => {
  const errors = [];
  const request = { ...edit, text: "保密的演讲稿正文" };
  let failure;
  const f = await fixture(t, {
    handleStructuredLogs({ level, message }) {
      if (level === "error") errors.push(message);
    },
    outboundService: () =>
      new Response(
        [failure, request.instruction, request.text, provider.apiKey].join(" "),
        { status: 503 },
      ),
  });
  await f.setup();
  await addSession(f);
  await json(f, "PUT", "/api/settings/llm-providers", provider);
  const { id } = await json(f, "POST", docs, draft, 201);
  for (failure of ["No replicas", "Capacity exhausted"]) {
    const result = await json(
      f,
      "POST",
      docs + "/" + id + "/ask",
      request,
      400,
    );
    assert.equal(result.code, "ai_failed");
    assert.match(result.error, /HTTP 503/);
    assert.equal(errors.length, 1);
    const log = errors.pop();
    assert.ok(log.includes(failure));
    assert.match(log, /upstreamStatus\W+503/);
    assert.doesNotMatch(log, /演讲稿正文|开场白|test-key/);
    assert.ok(!JSON.stringify(result).includes(failure));
  }
});
