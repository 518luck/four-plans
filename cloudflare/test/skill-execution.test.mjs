import assert from "node:assert/strict";
import { test } from "node:test";
import { unzipSync, zipSync } from "fflate";
import { fixture, origin } from "./fixture.mjs";
import { completion, disableChatTitles } from "./chat-fixture.mjs";

async function runJob(request) {
  const { pack, job } = await request.json();
  if (job.name)
    assert.ok(pack.files.some((file) => file.path === job.commands[0][1]));
  else assert.equal(pack, undefined);
  if (job.files?.[0].content === "short")
    return Response.json({ error: "篇幅不足", log: [] });
  const files = job.outputs.map((name) =>
    Buffer.from(
      job.files?.find((f) => f.name === name)?.content ?? name,
    ).toString("base64"),
  );
  return Response.json({
    files,
    log: ["检查通过", JSON.stringify(job.commands ?? [])],
  });
}

// Keep the production Worker, Pi loop, D1 and download routes. Replace only the
// external model and private service for the Miniflare regression.
async function setup(
  t,
  steps,
  {
    frontmatter = "",
    install = true,
    service,
    usage,
    migrationCount,
    instructions = "写成稿后校验。",
  } = {},
) {
  const requests = [];
  const f = await fixture(
    t,
    {
      serviceBindings: { SKILL_SANDBOX: service ?? runJob },
      outboundService: async (req) => {
        const body = await req.json();
        const call = steps[requests.length];
        requests.push(body);
        return completion("已完成", body, call ? [call] : [], usage);
      },
    },
    migrationCount,
  );
  await f.setup();
  await disableChatTitles(f);
  const model = "fixture-model";
  const provider = await f.send("PUT", "/api/settings/llm-providers", {
    id: "fixture",
    name: "测试",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: model,
    models: [{ id: model, contextWindow: 128_000, maxOutputTokens: 65_536 }],
  });
  assert.equal(provider.status, 200);
  if (install) {
    const saved = await f.send("PUT", "/api/chat/skills", {
      markdown: `---\nname: author\ndescription: 写文章\n${frontmatter}---\n${instructions}`,
      files: [{ path: "scripts/check.py", base64: btoa("print(1)") }],
    });
    assert.ok(saved.ok);
  }
  const reply = await f.send("POST", "/api/chat/send", {
    providerId: "fixture",
    model,
    content: "交付文件",
    includeContext: false,
  });
  assert.equal(reply.status, 200, await reply.clone().text());
  return { f, requests, ...(await reply.json()) };
}
const activate = { name: "load_skill", args: { name: "author" } };
function run(content, name = "文章.md") {
  return {
    name: "run_skill",
    args: {
      name: "author",
      files: [{ name, content }],
      commands: [["python3", "scripts/check.py", name]],
      outputs: [name, "cover.png"],
    },
  };
}
test("工具返回后按 Pi 统计的剩余上下文重新分配输出，轨迹与请求一致", async (t) => {
  const { f, requests, session } = await setup(t, [activate], {
    usage: { prompt_tokens: 99_000, completion_tokens: 1_000 },
  });
  assert.equal(requests[0].max_tokens, 65_536);
  assert.ok(requests[1].max_tokens > 0 && requests[1].max_tokens < 28_000);
  const res = await f.send(
    "GET",
    "/api/chat/sessions/" + session.id + "/trajectory",
  );
  const { runs } = await res.json();
  const messages = runs[0].records.filter((r) => r.kind === "message");
  assert.deepEqual(
    messages.map((r) => r.options.maxTokens),
    requests.map((r) => r.max_tokens),
  );
});

test("skill results are downloadable after a failed check and repair, and cascade with the chat", async (t) => {
  const { f, requests, session, assistantMessage } = await setup(t, [
    activate,
    run("short"),
    run("正文"),
  ]);
  assert.ok(requests.every((request) => request.max_tokens === 65_536));
  const tool = requests[0].tools.find((t) => t.function.name === "run_skill");
  assert.match(tool.function.description, /自动.*打包下载 ZIP/);
  assert.match(tool.function.description, /无需.*压缩脚本/);
  assert.doesNotMatch(requests[2].messages.at(-1).content, /打包下载 ZIP/);
  assert.match(requests[3].messages.at(-1).content, /打包下载 ZIP/);
  assert.match(requests[2].messages.at(-1).content, /篇幅不足/);
  assert.match(requests[2].messages.at(-1).content, /已销毁.*files.*全文/);
  assert.match(requests[3].messages.at(-1).content, /检查通过/);
  const url = "/api/chat/artifacts/" + assistantMessage.id;
  assert.ok(assistantMessage.content.includes("[打包下载 ZIP](" + url + ")"));
  assert.ok(assistantMessage.content.includes(url + "/%E6%96%87%E7%AB%A0.md"));
  assert.equal((await f.mf.dispatchFetch(origin + url)).status, 401);
  const file = await f.send("GET", url + "/" + encodeURIComponent("文章.md"));
  assert.match(file.headers.get("Content-Disposition"), /attachment/);
  assert.equal(await file.text(), "正文");
  const zip = await f.send("GET", url);
  assert.equal(zip.headers.get("Content-Type"), "application/zip");
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.equal(new TextDecoder().decode(entries["文章.md"]), "正文");
  assert.equal(new TextDecoder().decode(entries["cover.png"]), "cover.png");
  assert.equal((await f.send("GET", url + "/missing")).status, 404);
  assert.equal(
    (await f.send("DELETE", "/api/chat/sessions/" + session.id)).status,
    204,
  );
  assert.equal((await f.send("GET", url)).status, 404);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) FROM ai_chat_artifacts")
      .first("count(*)"),
    0,
  );
});
test("ZIP feedback counts distinct files across successful calls in one reply", async (t) => {
  function single(name, content) {
    const job = run(content, name);
    job.args.outputs = [name];
    return job;
  }
  const { requests, assistantMessage } = await setup(t, [
    activate,
    single("文章.md", "初稿"),
    single("文章.md", "修订稿"),
    single("附录.md", "附录"),
  ]);
  for (const request of requests.slice(2, 4)) {
    assert.match(request.messages.at(-1).content, /文章.md/);
    assert.doesNotMatch(request.messages.at(-1).content, /打包下载 ZIP/);
  }
  assert.match(requests[4].messages.at(-1).content, /打包下载 ZIP/);
  assert.match(assistantMessage.content, /打包下载 ZIP/);
});

test("skill execution requires activation, rejects traversal and never publishes failed outputs", async (t) => {
  const { requests, assistantMessage, f } = await setup(t, [
    run("unread"),
    activate,
    run("outside", "../outside.md"),
    run("short"),
  ]);
  assert.match(requests[1].messages.at(-1).content, /load_skill/);
  assert.match(requests[3].messages.at(-1).content, /Validation failed/);
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
  assert.equal(
    (await f.send("GET", "/api/chat/artifacts/" + assistantMessage.id)).status,
    404,
  );
});

test("without installed skills a standalone job can generate and convert files, then deliver all results", async (t) => {
  const outputs = ["方案.docx", "汇报.pptx", "清单.xlsx", "方案.pdf"];
  const commands = [
    ["python3", "build.py"],
    ["libreoffice", "--headless", "--convert-to", "pdf", outputs[0]],
  ];
  const { requests, assistantMessage, f } = await setup(
    t,
    [
      {
        name: "run_skill",
        args: {
          files: [{ name: "build.py", content: "print('example')" }],
          commands,
          outputs,
        },
      },
    ],
    { install: false },
  );
  const names = requests[0].tools.map((t) => t.function.name);
  assert.ok(names.includes("run_skill"));
  assert.ok(!names.includes("load_skill"));
  assert.ok(
    requests[1].messages.at(-1).content.includes(JSON.stringify(commands)),
  );
  const url = "/api/chat/artifacts/" + assistantMessage.id;
  const zip = await f.send("GET", url);
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.deepEqual(Object.keys(entries).sort(), outputs.slice().sort());
  for (const name of outputs) {
    assert.ok(
      assistantMessage.content.includes(url + "/" + encodeURIComponent(name)),
    );
    const file = await f.send("GET", url + "/" + encodeURIComponent(name));
    assert.equal(await file.text(), name);
  }
});

test("run_skill 可向京东云请求公开网页截图，仍通过会话鉴权下载", async (t) => {
  const received = [];
  const job = { webUrl: "https://example.org/", outputs: ["page.png"] };
  const { f, requests, assistantMessage } = await setup(
    t,
    [
      { name: "run_skill", args: { ...job, webUrl: "file:///etc/hosts" } },
      { name: "run_skill", args: job },
    ],
    {
      install: false,
      service: async (req) => {
        received.push(await req.clone().json());
        return runJob(req);
      },
    },
  );
  assert.match(requests[1].messages.at(-1).content, /Validation failed/);
  assert.deepEqual(received, [{ job }]);
  const path = "/api/chat/artifacts/" + assistantMessage.id + "/page.png";
  assert.equal((await f.mf.dispatchFetch(origin + path)).status, 401);
  assert.equal(await (await f.send("GET", path)).text(), "page.png");
});

test("a check without outputs returns the command log and creates no download", async (t) => {
  const { requests, assistantMessage } = await setup(t, [
    {
      name: "run_skill",
      args: { name: "", commands: [["python3", "--version"]], outputs: [] },
    },
  ]);
  assert.match(requests[1].messages.at(-1).content, /检查通过/);
  assert.match(requests[1].messages.at(-1).content, /工作目录已销毁/);
  assert.doesNotMatch(requests[1].messages.at(-1).content, /已生成/);
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
});

test("run_skill 按顺序传递超过八条命令和日志，成功与失败仍校验日志长度", async (t) => {
  const log = Array.from({ length: 12 }, (_, i) => "step-" + (i + 1));
  const commands = log.map((line) => ["echo", line]);
  const received = [];
  const results = [
    { log, files: [] },
    { log, error: "检查失败" },
    { log: [...log, "x".repeat(4097)], files: [] },
  ];
  const { requests } = await setup(
    t,
    results.map((_, i) => ({
      name: "run_skill",
      args: { commands: [...commands, ["echo", "attempt-" + i]], outputs: [] },
    })),
    {
      install: false,
      service: async (req) => {
        const { job } = await req.json();
        received.push(job.commands);
        return Response.json(results[received.length - 1]);
      },
    },
  );
  assert.equal(received.length, 3);
  for (const [i, cmds] of received.entries())
    assert.deepEqual(cmds, [...commands, ["echo", "attempt-" + i]]);
  const replies = requests.slice(1).map((req) => req.messages.at(-1).content);
  for (const text of replies.slice(0, 2))
    assert.ok(text.includes(log.join("\n")));
  assert.match(replies[0], /执行成功/);
  assert.match(replies[1], /检查失败/);
  assert.match(replies[2], /日志无效/);
});

test("invalid command arrays and unsafe output paths cannot reach the sandbox", async (t) => {
  const { requests, assistantMessage } = await setup(t, [
    { name: "run_skill", args: { commands: [[]], outputs: ["ok.txt"] } },
    {
      name: "run_skill",
      args: { commands: [["python3", "build.py"]], outputs: ["../report.pdf"] },
    },
    {
      name: "run_skill",
      args: {
        commands: [["python3", "build.py"]],
        outputs: ["重复.docx", "重复.docx"],
      },
    },
    { name: "run_skill", args: { outputs: [] } },
  ]);
  for (const request of requests.slice(1, 4))
    assert.match(request.messages.at(-1).content, /Validation failed/);
  assert.match(requests[4].messages.at(-1).content, /请提供/);
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
});

test("a skill can opt out of model activation and execution", async (t) => {
  const { requests, assistantMessage } = await setup(
    t,
    [activate, run("正文")],
    { frontmatter: "disable-model-invocation: true\n" },
  );
  assert.match(requests[1].messages.at(-1).content, /禁止模型自主调用/);
  assert.match(requests[2].messages.at(-1).content, /请先用 load_skill/);
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
});

test("the private service receives only the active package and job, and returns ordered binary files", async (t) => {
  const calls = [];
  const job = run("正文");
  const { f, requests, assistantMessage } = await setup(
    t,
    [run("未激活"), activate, job],
    {
      instructions: "四格计划只读脚本。",
      async service(request) {
        calls.push({
          url: request.url,
          method: request.method,
          auth: request.headers.get("Authorization"),
          body: await request.json(),
        });
        return Response.json({
          log: ["脚本已执行"],
          files: [Buffer.from("正文").toString("base64"), "/wAB"],
        });
      },
    },
  );
  assert.equal(calls.length, 1, requests.at(-1).messages.at(-1).content);
  const [call] = calls;
  assert.equal(call.url, "https://skills.internal/run");
  assert.equal(call.method, "POST");
  assert.equal(call.auth, null);
  assert.deepEqual(Object.keys(call.body).sort(), ["job", "pack"]);
  assert.deepEqual(call.body.job, job.args);
  assert.deepEqual(call.body.pack.files, [
    { path: "scripts/check.py", base64: btoa("print(1)") },
  ]);
  assert.match(call.body.pack.markdown, /四格计划只读脚本。$/);
  assert.match(
    requests[2].messages.at(-1).content,
    /四格计划只读脚本。.*本轮已启用 run_skill.*"name":"author"/s,
  );
  assert.match(requests.at(-1).messages.at(-1).content, /脚本已执行/);
  const url = "/api/chat/artifacts/" + assistantMessage.id;
  const zip = await f.send("GET", url);
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.equal(new TextDecoder().decode(files["文章.md"]), "正文");
  assert.deepEqual([...files["cover.png"]], [255, 0, 1]);
});

test("standalone remote failures and incomplete or oversized replies never publish files", async (t) => {
  const responses = [
    new Response("private service detail", { status: 502 }),
    Response.json({ log: ["第一步成功"], error: "命令退出码 1" }),
    Response.json({ log: [], files: ["YQ=="] }),
    Response.json({ log: [], files: ["YQ==", ""] }),
    Response.json({
      log: [],
      files: ["YQ==", Buffer.alloc(1024 * 1024 + 1).toString("base64")],
    }),
  ];
  const jobs = [];
  const { requests, assistantMessage } = await setup(
    t,
    responses.map((_, i) => ({
      name: "run_skill",
      args: {
        commands: [["python3", "-c", "print(" + i + ")"]],
        outputs: ["a.txt", "b.txt"],
      },
    })),
    {
      install: false,
      async service(request) {
        jobs.push(await request.json());
        return responses.shift();
      },
    },
  );
  assert.equal(jobs.length, 5, requests.at(-1).messages.at(-1).content);
  assert.ok(jobs.every((job) => !("pack" in job)));
  assert.match(requests[1].messages.at(-1).content, /暂时不可用/);
  assert.doesNotMatch(
    requests[1].messages.at(-1).content,
    /private service detail/,
  );
  assert.match(requests[2].messages.at(-1).content, /第一步成功.*命令退出码/s);
  for (const request of requests.slice(3))
    assert.match(request.messages.at(-1).content, /无效/);
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
});

test("Word、Excel 编辑保存后单文件及 ZIP 读取新版，拒绝格式错误、只读和新增文件", async (t) => {
  const job = run("原件", "执行单.docx");
  job.args.outputs = ["执行单.docx", "预算.xlsx", "介绍.pptx", "手册.pdf"];
  const { f, assistantMessage, session } = await setup(t, [activate, job]);
  const url = "/api/chat/artifacts/" + assistantMessage.id;
  const doc = url + "/" + encodeURIComponent("执行单.docx");
  const sheet = url + "/" + encodeURIComponent("预算.xlsx");
  const office = (part) =>
    zipSync({
      "[Content_Types].xml": Buffer.from("<Types/>"),
      [part]: Buffer.from("<root>新版</root>"),
    });
  const word = office("word/document.xml");
  const excel = office("xl/workbook.xml");
  assert.equal(
    (await f.mf.dispatchFetch(origin + doc, { method: "PUT", body: word }))
      .status,
    401,
  );
  for (const name of ["介绍.pptx", "手册.pdf"])
    assert.equal(
      (await f.send("PUT", url + "/" + encodeURIComponent(name), word)).status,
      400,
    );
  const match = { "If-Match": (await f.send("GET", doc)).headers.get("ETag") };
  const sheetMatch = {
    "If-Match": (await f.send("GET", sheet)).headers.get("ETag"),
  };
  assert.equal(
    (await f.send("PUT", url + "/missing.docx", word, match)).status,
    404,
  );
  assert.equal((await f.send("PUT", doc, excel, match)).status, 400);
  assert.equal(
    (await f.send("PUT", sheet, new Uint8Array([1]), sheetMatch)).status,
    400,
  );
  assert.equal(
    (await f.send("PUT", doc, new Uint8Array(1048577), match)).status,
    413,
  );
  assert.equal(await (await f.send("GET", doc)).text(), "原件");
  for (const [path, bytes, headers] of [
    [doc, word, match],
    [sheet, excel, sheetMatch],
  ]) {
    const saved = await f.send("PUT", path, bytes, headers);
    assert.equal(saved.status, 204, await saved.text());
    assert.deepEqual(
      new Uint8Array(await (await f.send("GET", path)).arrayBuffer()),
      bytes,
    );
  }
  const files = unzipSync(
    new Uint8Array(await (await f.send("GET", url)).arrayBuffer()),
  );
  assert.deepEqual(files["执行单.docx"], word);
  assert.deepEqual(files["预算.xlsx"], excel);
  await f.send("DELETE", "/api/chat/sessions/" + session.id);
  assert.equal((await f.send("PUT", doc, word, match)).status, 404);
});

test("两窗口从同一版本编辑交付文件，只有一次写入成功，ZIP 与单文件一致", async (t) => {
  const job = run("原件", "清单.docx");
  job.args.outputs = ["清单.docx"];
  const { f, assistantMessage } = await setup(t, [activate, job], {
    migrationCount: 69,
  });
  await f.migrateTo();
  const base = "/api/chat/artifacts/" + assistantMessage.id;
  const path = base + "/" + encodeURIComponent("清单.docx");
  const old = await f.send("GET", path);
  assert.equal(await old.text(), "原件");
  const edits = ["甲", "乙"].map((value) =>
    zipSync({
      "[Content_Types].xml": Buffer.from("<Types/>"),
      "word/document.xml": Buffer.from(`<root>${value}</root>`),
    }),
  );
  const outcomes = await Promise.all(
    edits.map((data) =>
      f.send("PUT", path, data, {
        "If-Match": old.headers.get("ETag"),
      }),
    ),
  );
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [204, 412]);
  const winner = outcomes.findIndex((r) => r.ok);
  const latest = await f.send("GET", path);
  assert.ok(old.headers.get("ETag"));
  assert.notEqual(latest.headers.get("ETag"), old.headers.get("ETag"));
  assert.equal(
    outcomes[winner].headers.get("ETag"),
    latest.headers.get("ETag"),
  );
  assert.deepEqual(new Uint8Array(await latest.arrayBuffer()), edits[winner]);
  assert.equal((await f.send("PUT", path, edits[1 - winner])).status, 428);
  const zip = unzipSync(
    new Uint8Array(await (await f.send("GET", base)).arrayBuffer()),
  );
  assert.deepEqual(zip["清单.docx"], edits[winner]);
  assert.equal(
    (
      await f.send("PUT", path, edits[1 - winner], {
        "If-Match": latest.headers.get("ETag"),
      })
    ).status,
    204,
  );
});

test("替换交付文件按同一条回复的新总量限制 6 MB，超限保留原件", async (t) => {
  const job = run("原件", "清单.docx");
  job.args.outputs = ["清单.docx"];
  const {
    f,
    assistantMessage: { id },
  } = await setup(t, [activate, job]);
  const path =
    "/api/chat/artifacts/" + id + "/" + encodeURIComponent("清单.docx");
  const bytes = zipSync({
    "[Content_Types].xml": Buffer.from("<Types/>"),
    "word/document.xml": Buffer.from("<root>新版</root>"),
  });
  for (let i = 0; i < 6; i++) {
    await f.db
      .prepare(
        "INSERT INTO ai_chat_artifacts(message_id,name,data) VALUES(?,?,zeroblob(?))",
      )
      .bind(id, i + ".png", 1048576 - (i ? 0 : bytes.length - 1))
      .run();
  }
  const match = { "If-Match": (await f.send("GET", path)).headers.get("ETag") };
  assert.equal((await f.send("PUT", path, bytes, match)).status, 413);
  assert.equal(await (await f.send("GET", path)).text(), "原件");
  await f.db
    .prepare(
      "UPDATE ai_chat_artifacts SET data=zeroblob(length(data)-1) WHERE message_id=? AND name='0.png'",
    )
    .bind(id)
    .run();
  assert.equal((await f.send("PUT", path, bytes, match)).status, 204);
});
