import assert from "node:assert/strict";
import { test } from "vitest";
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

// Keep the production Worker, DSH loop, D1 and download routes. Replace only the
// external model and private service for the Miniflare regression.
async function setup(
  t,
  steps,
  {
    migrationCount,
    frontmatter = "",
    install = true,
    includeContext = false,
    contextWindow = 128_000,
    service,
    handleStructuredLogs,
    usage,
    instructions = "写成稿后校验。",
  } = {},
) {
  const requests = [];
  const f = await fixture(
    t,
    {
      serviceBindings: { SKILL_SANDBOX: service ?? runJob },
      handleStructuredLogs,
      outboundService: async (req) => {
        const body = await req.json();
        const call =
          typeof steps === "function"
            ? steps(body, requests)
            : steps[requests.length];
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
    models: [
      {
        id: model,
        contextWindow,
        maxOutputTokens: Math.min(65_536, contextWindow - 2048),
      },
    ],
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
    includeContext,
  });
  assert.equal(reply.status, 200, await reply.clone().text());
  return { f, requests, ...(await reply.json()) };
}
const activate = { name: "skill", args: { name: "author" } };

test("四格计划内置技能只能按需查阅，不能作为执行包发送到沙盒", async (t) => {
  const name = "four-plans";
  let jobs = 0;
  const { requests } = await setup(
    t,
    [
      { name: "skill", args: { name } },
      { name: "run_skill", args: { name, outputs: ["manual.md"] } },
    ],
    {
      install: false,
      includeContext: true,
      service: async () => {
        jobs++;
        return new Response(null, { status: 500 });
      },
    },
  );
  assert.match(requests[1].messages.at(-1).content, /references\/plans\.md/);
  assert.match(requests[2].messages.at(-1).content, /四格计划内置技能仅供查阅/);
  assert.equal(jobs, 0);
});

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
test("工具返回后按供应商统计的剩余上下文重新分配输出，轨迹与请求一致", async (t) => {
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
  assert.match(requests[1].messages.at(-1).content, /skill/);
  assert.match(
    requests[3].messages.at(-1).content,
    /invalid arguments: .*"files\[0\]\.name" must match pattern .*"outputs\[0\]" must match pattern/,
  );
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
  assert.ok(names.includes("skill"));
  assert.doesNotMatch(
    JSON.stringify(requests[0]),
    /scripts\/office|Creating with pptxgenjs/,
  );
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
  const { f, requests, assistantMessage, session } = await setup(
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
  assert.match(
    requests[1].messages.at(-1).content,
    /^invalid arguments: "webUrl" must match pattern/,
  );
  assert.ok(requests[1].messages.at(-1).content.includes('"^https://"'));
  assert.deepEqual(received, [
    { job, spill: { bytes: 1024 * 1024, files: 8, start: 1 } },
  ]);
  const overview = await (
    await f.send("GET", "/api/chat/sessions/" + session.id + "/overview")
  ).json();
  assert.deepEqual(overview.runs[0].links, [
    { url: job.webUrl, title: "example.org" },
  ]);
  assert.deepEqual(overview.outputs, [
    { messageId: assistantMessage.id, name: "page.png" },
  ]);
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

test("工具摘要记录显示名和参数摘要，只在显式传 name 时把 run_skill 记为技能调用", async (t) => {
  const { assistantMessage } = await setup(t, [
    activate,
    {
      name: "run_skill",
      args: {
        name: "author",
        commands: [["python3", "scripts/check.py", "文章.md"]],
        outputs: [],
      },
    },
    {
      name: "run_skill",
      args: { name: "", commands: [["python3", "--version"]], outputs: [] },
    },
    {
      name: "run_skill",
      args: { commands: [["python3", "--version"]], outputs: [] },
    },
  ]);
  assert.deepEqual(
    assistantMessage.toolCalls.map((call) => [call.toolName, call.skillName]),
    [
      ["skill", "author"],
      ["run_skill", "author"],
      ["run_skill", undefined],
      ["run_skill", undefined],
    ],
  );
  assert.deepEqual(
    assistantMessage.toolCalls.map((call) => [call.label, call.summary]),
    [
      ["加载技能", undefined],
      ["运行沙盒命令", "python3 scripts/check.py 文章.md"],
      ["运行沙盒命令", "python3 --version"],
      ["运行沙盒命令", "python3 --version"],
    ],
  );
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

test("命令输出超限时保存完整输出供 inputs 读取并随回复提供下载", async (t) => {
  const full = "日志行\n".repeat(700) + "末尾";
  const base64 = Buffer.from(full).toString("base64");
  const spill = { name: "command-output-2.log", base64 };
  const steps = [
    {
      name: "run_skill",
      args: {
        files: [{ name: "command-output-1.log", content: "print('build')" }],
        commands: [["python3", "command-output-1.log"]],
        outputs: ["报告.txt"],
      },
    },
    {
      name: "run_skill",
      args: {
        inputs: [{ name: spill.name }],
        commands: [["cat", spill.name]],
        outputs: [],
      },
    },
  ];
  const seen = [];
  const { f, requests, assistantMessage, session } = await setup(t, steps, {
    install: false,
    async service(request) {
      const body = await request.json();
      seen.push(body);
      if (seen.length === 1)
        return Response.json({
          log: [
            "python3\n预览\n[输出已截断：显示前 2000 字节 / 共 " +
              Buffer.byteLength(full) +
              " 字节；完整输出已保存为 command-output-2.log，可在后续 run_skill 中用 inputs 读取]",
          ],
          spills: [spill],
          files: [Buffer.from("交付内容").toString("base64")],
        });
      return Response.json({ log: ["已读取完整输出"], spills: [], files: [] });
    },
  });
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[0].spill, {
    bytes: 1024 * 1024,
    files: 8,
    start: 2,
  });
  assert.deepEqual(seen[1].inputs, [{ name: spill.name, base64 }]);
  assert.deepEqual(seen[1].spill, {
    bytes: 1024 * 1024 - Buffer.byteLength(full),
    files: 7,
    start: 3,
  });
  assert.match(requests[1].messages.at(-1).content, /输出已截断/);
  assert.match(requests[1].messages.at(-1).content, /inputs 读取/);
  assert.match(
    requests[1].messages.at(-1).content,
    /完整输出将随本条回复提供下载：command-output-2\.log/,
  );
  assert.match(requests[1].messages.at(-1).content, /打包下载 ZIP/);
  assert.match(requests[2].messages.at(-1).content, /已读取完整输出/);
  assert.match(assistantMessage.toolCalls[0].output, /输出已截断：显示前 2000 字节/);
  const detail = await (
    await f.send("GET", "/api/chat/sessions/" + session.id)
  ).json();
  assert.match(
    detail.messages.at(-1).toolCalls[0].output,
    /完整输出已保存为 command-output-2\.log/,
  );
  const base = "/api/chat/artifacts/" + assistantMessage.id;
  const reportUrl = base + "/" + encodeURIComponent("报告.txt");
  const logUrl = base + "/" + encodeURIComponent(spill.name);
  assert.ok(
    assistantMessage.content.endsWith(
      "\n\n[报告.txt](" +
        reportUrl +
        ") · [command-output-2.log](" +
        logUrl +
        ") · [打包下载 ZIP](" +
        base +
        ")",
    ),
    assistantMessage.content,
  );
  const stored = await f.db
    .prepare(
      "SELECT name,byte_size AS bytes,object_key AS key FROM ai_chat_spills WHERE message_id=?",
    )
    .bind(assistantMessage.id)
    .all();
  assert.deepEqual(
    stored.results.map(({ name, bytes }) => [name, bytes]),
    [[spill.name, Buffer.byteLength(full)]],
  );
  const bucket = await f.mf.getR2Bucket("FILES");
  assert.equal(
    await (await bucket.get(stored.results[0].key)).text(),
    full,
  );
  const reportFile = await f.send("GET", reportUrl);
  assert.match(reportFile.headers.get("Content-Disposition"), /attachment/);
  assert.equal(await reportFile.text(), "交付内容");
  const logFile = await f.send("GET", logUrl);
  assert.match(logFile.headers.get("Content-Disposition"), /attachment/);
  assert.equal(await logFile.text(), full);
  assert.equal((await f.mf.dispatchFetch(origin + logUrl)).status, 401);
  assert.equal((await f.send("GET", base + "/missing.log")).status, 404);
  const zip = await f.send("GET", base);
  assert.equal(zip.headers.get("Content-Type"), "application/zip");
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.equal(new TextDecoder().decode(entries["报告.txt"]), "交付内容");
  assert.equal(new TextDecoder().decode(entries[spill.name]), full);
  const overview = await (
    await f.send("GET", "/api/chat/sessions/" + session.id + "/overview")
  ).json();
  assert.deepEqual(
    overview.outputs.map((output) => output.name).sort(),
    ["报告.txt", spill.name].sort(),
  );
  assert.ok(
    overview.outputs.every(
      (output) => output.messageId === assistantMessage.id,
    ),
  );
  steps[requests.length] = {
    name: "run_skill",
    args: {
      inputs: [{ name: spill.name }],
      commands: [["cat", spill.name]],
      outputs: [],
    },
  };
  const next = await f.send("POST", "/api/chat/send", {
    content: "继续读完整输出",
    sessionId: session.id,
    providerId: "fixture",
    model: "fixture-model",
    includeContext: false,
  });
  assert.equal(next.status, 200, await next.clone().text());
  assert.equal(seen.length, 3);
  assert.deepEqual(seen[2].inputs, [{ name: spill.name, base64 }]);
  assert.match(requests.at(-1).messages.at(-1).content, /已读取完整输出/);
  assert.equal(
    (await f.send("DELETE", "/api/chat/sessions/" + session.id)).status,
    204,
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) FROM ai_chat_spills").first("count(*)"),
    0,
  );
  assert.equal((await f.send("GET", logUrl)).status, 404);
});

test("失败命令返回的完整输出仍保存，后续 inputs 可读", async (t) => {
  const full = "错误日志\n".repeat(700) + "根因";
  const base64 = Buffer.from(full).toString("base64");
  const spill = { name: "command-output-1.log", base64 };
  const steps = [
    {
      name: "run_skill",
      args: { commands: [["python3", "build.py"]], outputs: ["报告.txt"] },
    },
    {
      name: "run_skill",
      args: {
        inputs: [{ name: spill.name }],
        commands: [["cat", spill.name]],
        outputs: [],
      },
    },
  ];
  const seen = [];
  const { f, requests, assistantMessage } = await setup(t, steps, {
    install: false,
    async service(request) {
      const body = await request.json();
      seen.push(body);
      if (seen.length === 1)
        return Response.json({
          log: ["准备完成"],
          spills: [spill],
          error:
            "退出码 1，\n[输出已截断：显示前 2000 字节 / 共 " +
            Buffer.byteLength(full) +
            " 字节；完整输出已保存为 command-output-1.log，可在后续 run_skill 中用 inputs 读取]",
        });
      return Response.json({ log: ["读到日志"], spills: [], files: [] });
    },
  });
  assert.match(requests[1].messages.at(-1).content, /退出码 1/);
  assert.match(
    requests[1].messages.at(-1).content,
    /完整输出已保存为 command-output-1\.log/,
  );
  assert.match(
    requests[1].messages.at(-1).content,
    /完整输出将随本条回复提供下载：command-output-1\.log/,
  );
  assert.match(requests[1].messages.at(-1).content, /本次沙盒已销毁/);
  assert.deepEqual(seen[1].inputs, [{ name: spill.name, base64 }]);
  const base = "/api/chat/artifacts/" + assistantMessage.id;
  const logUrl = base + "/" + encodeURIComponent(spill.name);
  assert.ok(
    assistantMessage.content.endsWith(
      "\n\n[command-output-1.log](" + logUrl + ")",
    ),
    assistantMessage.content,
  );
  assert.doesNotMatch(assistantMessage.content, /打包下载 ZIP/);
  assert.equal(await (await f.send("GET", logUrl)).text(), full);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) FROM ai_chat_spills WHERE message_id=?")
      .bind(assistantMessage.id)
      .first("count(*)"),
    1,
  );
});

test("非法的输出文件响应不会保存或发布", async (t) => {
  const warnings = [];
  const big = Buffer.alloc(1024 * 1024 + 1).toString("base64");
  const responses = [
    Response.json({
      log: [],
      files: [],
      spills: [{ name: "bad.log", base64: "YQ==" }],
    }),
    Response.json({
      log: [],
      files: [],
      spills: [{ name: "command-output-9.log", base64: "YQ==" }],
    }),
    Response.json({
      log: [],
      files: [],
      spills: [{ name: "command-output-1.log", base64: "private-invalid!" }],
    }),
    Response.json({
      log: [],
      files: [],
      spills: [{ name: "command-output-1.log", base64: "" }],
    }),
    Response.json({
      log: [],
      files: [],
      spills: [
        { name: "command-output-1.log", base64: "YQ==" },
        { name: "command-output-1.log", base64: "YQ==" },
      ],
    }),
    Response.json({
      log: [],
      files: [],
      spills: [{ name: "command-output-1.log", base64: big }],
    }),
  ];
  const { f, requests, assistantMessage } = await setup(
    t,
    responses.map((_, index) => ({
      name: "run_skill",
      args: { commands: [["echo", "attempt-" + index]], outputs: [] },
    })),
    {
      install: false,
      handleStructuredLogs({ level, message }) {
        if (level === "warn") warnings.push(message);
      },
      service: async () => responses.shift(),
    },
  );
  assert.equal(warnings.length, 6);
  assert.match(warnings[0], /reason\W+invalid_response/);
  assert.match(warnings[1], /reason\W+spill_name/);
  assert.match(warnings[2], /reason\W+invalid_base64/);
  assert.match(warnings[3], /reason\W+empty_spill/);
  assert.match(warnings[4], /reason\W+duplicate_spill/);
  assert.match(warnings[5], /reason\W+spill_budget/);
  for (const request of requests.slice(1))
    assert.match(request.messages.at(-1).content, /无效/);
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
  assert.equal(
    await f.db.prepare("SELECT count(*) FROM ai_chat_spills").first("count(*)"),
    0,
  );
});

test("模型收到的沙盒错误和日志保留命令名与文件名", async (t) => {
  const warnings = [];
  const { requests } = await setup(
    t,
    [
      {
        name: "run_skill",
        args: {
          commands: [["python3", "build.py"]],
          outputs: ["报告.docx"],
        },
      },
    ],
    {
      install: false,
      handleStructuredLogs({ level, message }) {
        if (level === "warn") warnings.push(message);
      },
      service: async () =>
        Response.json({
          log: [
            "python3\nbuild.py: 无法写入 报告.docx\nAPI_KEY=sk-fixture-secret",
          ],
          error: "退出码 1，python3 build.py: 报告.docx 不存在",
        }),
    },
  );
  const text = requests[1].messages.at(-1).content;
  assert.match(text, /python3 build\.py: 报告\.docx 不存在/);
  assert.match(text, /build\.py: 无法写入 报告\.docx/);
  assert.match(text, /sk-fixture-secret/);
  assert.doesNotMatch(text, /REDACTED|已隐藏/);
  assert.equal(warnings.length, 1);
  assert.doesNotMatch(warnings[0], /sk-fixture-secret|报告\.docx|build\.py/);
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
  const messages = requests
    .slice(1, 4)
    .map((request) => request.messages.at(-1).content);
  assert.match(
    messages[0],
    /invalid arguments: "commands\[0\]" must have at least 1 item/,
  );
  assert.match(
    messages[1],
    /invalid arguments: "outputs\[0\]" must match pattern/,
  );
  assert.match(
    messages[2],
    /invalid arguments: "outputs" items must be unique \(duplicate at indexes 0 and 1\)/,
  );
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
  assert.match(requests[2].messages.at(-1).content, /请先用 skill/);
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
  assert.deepEqual(Object.keys(call.body).sort(), ["job", "pack", "spill"]);
  assert.deepEqual(call.body.job, job.args);
  assert.deepEqual(call.body.spill, {
    bytes: 1024 * 1024,
    files: 8,
    start: 1,
  });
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
    new Response("Runner offline. token=private-token", {
      status: 502,
      headers: { "x-request-id": "runner-502" },
    }),
    Response.json({ log: ["第一步成功"], error: "命令退出码 1" }),
    Response.json({ log: [], files: ["YQ=="] }),
    Response.json({ log: [], files: ["YQ==", ""] }),
    Response.json({ log: [], files: ["YQ==", "private-invalid-base64!"] }),
    Response.json({
      log: [],
      files: ["YQ==", Buffer.alloc(1024 * 1024 + 1).toString("base64")],
    }),
  ];
  const jobs = [];
  const warnings = [];
  const { requests, assistantMessage, session } = await setup(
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
      handleStructuredLogs({ level, message }) {
        if (level === "warn") warnings.push(message);
      },
      async service(request) {
        jobs.push(await request.json());
        return responses.shift();
      },
    },
  );
  assert.equal(jobs.length, 6, requests.at(-1).messages.at(-1).content);
  assert.equal(warnings.length, 6);
  assert.match(warnings[0], /upstreamStatus\W+502\b/);
  assert.match(warnings[0], /Runner offline/);
  assert.match(warnings[0], /runner-502/);
  assert.match(warnings[1], /命令退出码 1/);
  assert.match(warnings[2], /reason\W+file_count/);
  assert.match(warnings[3], /reason\W+empty_file/);
  assert.match(warnings[4], /reason\W+invalid_base64/);
  assert.match(warnings[4], /causeType\W+SyntaxError/);
  assert.match(warnings[5], /reason\W+file_too_large/);
  assert.ok(
    warnings.every(
      (warning) =>
        warning.includes(session.id) && warning.includes(assistantMessage.id),
    ),
    "sandbox failures should retain the session and reply request ids",
  );
  assert.doesNotMatch(
    warnings.join("\n"),
    /private|第一步成功|YQ==|python3|a\.txt/,
  );
  assert.ok(jobs.every((job) => !("pack" in job)));
  assert.match(requests[1].messages.at(-1).content, /暂时不可用/);
  assert.doesNotMatch(
    requests[1].messages.at(-1).content,
    /Runner offline|private-token/,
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
  assert.equal(await (await f.send("GET", doc)).text(), "原件");
  const bucket = await f.mf.getR2Bucket("FILES");
  const stored = await f.db
    .prepare(
      "SELECT object_key,length(data) AS len,byte_size FROM ai_chat_artifacts WHERE message_id=? AND name=?",
    )
    .bind(assistantMessage.id, "执行单.docx")
    .first();
  assert.equal(stored.len, 0);
  assert.equal(stored.byte_size, Buffer.byteLength("原件"));
  assert.equal(await (await bucket.get(stored.object_key)).text(), "原件");
  assert.equal((await f.send("GET", doc + "/versions")).status, 404);
  const main = "/api/chat/sessions/" + session.id;
  const overview = await (await f.send("GET", main + "/overview")).json();
  assert.equal(overview.outputs.length, 4);
  assert.ok(overview.outputs.every((f) => f.messageId === assistantMessage.id));
  const branch = await (await f.send("POST", main + "/branches", {})).json();
  assert.equal(branch.inherited, 2);
  const child = "/api/chat/sessions/" + branch.id;
  assert.equal((await (await f.send("GET", child)).json()).messages.length, 2);
  assert.equal((await f.send("DELETE", child)).status, 204);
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
  assert.equal((await f.send("PUT", url + "/missing.docx", word)).status, 404);
  assert.equal((await f.send("PUT", doc, excel)).status, 400);
  assert.equal((await f.send("PUT", sheet, new Uint8Array([1]))).status, 400);
  assert.equal((await f.send("PUT", doc, new Uint8Array(1048577))).status, 413);
  assert.equal(await (await f.send("GET", doc)).text(), "原件");
  for (const [path, bytes] of [
    [doc, word],
    [sheet, excel],
  ]) {
    const saved = await f.send("PUT", path, bytes);
    assert.equal(saved.status, 204, await saved.text());
    assert.deepEqual(
      new Uint8Array(await (await f.send("GET", path)).arrayBuffer()),
      bytes,
    );
  }
  const previous = doc + "/versions/1";
  assert.equal((await f.send("GET", previous)).status, 404);
  assert.equal((await f.send("PUT", doc, word)).status, 204);
  const files = unzipSync(
    new Uint8Array(await (await f.send("GET", url)).arrayBuffer()),
  );
  assert.deepEqual(files["执行单.docx"], word);
  assert.deepEqual(files["预算.xlsx"], excel);
  await f.send("DELETE", "/api/chat/sessions/" + session.id);
  assert.equal((await f.send("PUT", doc, word)).status, 404);
  assert.equal((await f.send("GET", previous)).status, 404);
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
  assert.equal((await f.send("PUT", path, bytes)).status, 413);
  assert.equal(await (await f.send("GET", path)).text(), "原件");
  await f.db
    .prepare(
      "UPDATE ai_chat_artifacts SET data=zeroblob(length(data)-1) WHERE message_id=? AND name='0.png'",
    )
    .bind(id)
    .run();
  assert.equal((await f.send("PUT", path, bytes)).status, 204);
});

test("内置官方技能按需加载原包，包含校验资源和许可证", async (t) => {
  const sizes = { docx: 61, pptx: 58, xlsx: 53, pdf: 12 };
  const steps = Object.keys(sizes).flatMap((ext) => [
    { name: "skill", args: { name: "office-" + ext } },
    {
      name: "run_skill",
      args: { name: "office-" + ext, commands: [["true"]], outputs: [] },
    },
  ]);
  const seen = [];
  const { requests } = await setup(t, steps, {
    install: false,
    service: async (req) => {
      const { pack, job } = await req.json();
      const ext = job.name.slice(7);
      seen.push([ext, pack.files.length + 1]);
      assert.ok(pack.markdown.includes("name: " + ext));
      assert.match(
        atob(pack.files.find((f) => f.path === "LICENSE.txt").base64),
        /Apache License/,
      );
      if (ext !== "pdf")
        assert.ok(pack.files.some((f) => f.path.endsWith("wml.xsd")));
      return Response.json({ files: [], log: ["OK"] });
    },
  });
  const initial = JSON.stringify(requests[0]);
  for (const ext of Object.keys(sizes))
    assert.ok(initial.includes("office-" + ext));
  assert.doesNotMatch(initial, /scripts\/office|Verify the output|\.xsd/);
  assert.match(requests[1].messages.at(-1).content, /Verify the output/);
  assert.deepEqual(seen, Object.entries(sizes));
  assert.match(requests.at(-1).messages.at(-1).content, /OK/);
});

test("较小窗口只读 PPT 所需章节", async (t) => {
  const steps = [{ name: "skill", args: { name: "office-pptx" } }];
  const { f, requests, session } = await setup(t, steps, {
    contextWindow: 16384,
    install: false,
  });
  const text = requests[1].messages.at(-1).content;
  assert.match(text, /offset=\d+/);
  const offset = Number(text.match(/(\d+) QA \(Required\)/)[1]);
  steps[requests.length] = {
    name: "skill",
    args: { name: "office-pptx", offset },
  };
  const res = await f.send("POST", "/api/chat/send", {
    content: "看质检章节",
    sessionId: session.id,
  });
  assert.equal(res.status, 200, await res.clone().text());
  assert.match(requests.at(-1).messages.at(-1).content, /## QA \(Required\)/);
});

test("本轮保留中间文件、交付后可续改，跨轮读手改新版本并隔离会话", async (t) => {
  const name = "预算.xlsx";
  const job = (args) => ({
    name: "run_skill",
    args: { commands: [["python3", "edit.py"]], outputs: [], ...args },
  });
  const steps = [
    job({ keep: ["draft.xlsx"] }),
    job({ inputs: [{ name: "draft.xlsx" }], outputs: [name] }),
    job({ inputs: [{ name }], outputs: [name] }),
  ];
  const calls = [];
  const { f, requests, session, assistantMessage } = await setup(t, steps, {
    install: false,
    service: async (req) => {
      const { inputs, job } = await req.json();
      calls.push(inputs);
      return Response.json({
        files: job.outputs.map(() => btoa("version" + calls.length)),
        log: ["OK"],
      });
    },
  });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1], [
    { name: "draft.xlsx", base64: btoa("version1") },
  ]);
  assert.deepEqual(calls[2], [{ name, base64: btoa("version2") }]);
  assert.doesNotMatch(assistantMessage.content, /draft/);
  const path = "/api/chat/artifacts/" + assistantMessage.id + "/";
  assert.equal((await f.send("GET", path + "draft.xlsx")).status, 404);
  const file = path + encodeURIComponent(name);
  assert.equal(await (await f.send("GET", file)).text(), "version3");
  const updated = zipSync({
    "[Content_Types].xml": Buffer.from("<Types/>"),
    "xl/workbook.xml": Buffer.from("<root>编辑后</root>"),
  });
  assert.equal((await f.send("PUT", file, updated)).status, 204);
  async function more(sessionId, ref) {
    steps[requests.length] = job({ inputs: [ref], outputs: [name] });
    const r = await f.send("POST", "/api/chat/send", {
      content: "读取最新版",
      sessionId,
      providerId: "fixture",
      model: "fixture-model",
      includeContext: false,
    });
    assert.equal(r.status, 200, await r.clone().text());
  }
  await more(session.id, { name });
  const overview = await (
    await f.send("GET", "/api/chat/sessions/" + session.id + "/overview")
  ).json();
  assert.deepEqual(overview.runs[0].inputs, []);
  assert.deepEqual(overview.runs[1].inputs, [
    { name, messageId: assistantMessage.id },
  ]);
  assert.deepEqual(calls[3], [
    { name, base64: Buffer.from(updated).toString("base64") },
  ]);
  assert.ok(JSON.stringify(requests.at(-2)).includes(assistantMessage.id));
  assert.deepEqual(
    new Uint8Array(await (await f.send("GET", file)).arrayBuffer()),
    updated,
  );
  await more(undefined, { name, messageId: assistantMessage.id });
  assert.equal(calls.length, 4);
  assert.match(requests.at(-1).messages.at(-1).content, /当前会话找不到/);
});

test("8K 连续翻阅 PPT 技能时可保留最新页与工具配对", async (t) => {
  const pages = [];
  const { f, requests, session } = await setup(
    t,
    (body, prev) => {
      const last = body.messages.at(-1).content;
      const offset = Number(last.match(/offset=(\d+)/)?.[1]);
      if (prev.length) pages.push(last);
      if (prev.length && !offset) return;
      return {
        name: "skill",
        args: { name: "office-pptx", offset: offset || 0 },
      };
    },
    { contextWindow: 8192, install: false },
  );
  assert.ok(pages.length >= 3);
  assert.match(pages.at(-1), /## Dependencies|pdftoppm/);
  assert.ok(
    requests
      .at(-1)
      .messages.some((m) => m.role === "user" && m.content === "交付文件"),
  );
  assert.ok(
    requests
      .at(-1)
      .messages.some((m) => m.role === "tool" && m.content.includes("已收起")),
  );
  const { runs } = await (
    await f.send("GET", "/api/chat/sessions/" + session.id + "/trajectory")
  ).json();
  assert.deepEqual(
    runs[0].records
      .filter((r) => r.kind === "message")
      .map((r) => r.inputContext.foldedSkills),
    requests.map(
      ({ messages }) =>
        messages.filter(
          (m) => m.role === "tool" && m.content.includes("已收起"),
        ).length,
    ),
  );
});

test("仅保留的渲染图返回视觉模型且不会发布下载链接", async (t) => {
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lBwAAAAASUVORK5CYII=";
  const { assistantMessage, requests } = await setup(
    t,
    [
      {
        name: "run_skill",
        args: { keep: ["view.png"], outputs: [], commands: [["render"]] },
      },
    ],
    {
      install: false,
      service: () => Response.json({ log: ["render"], files: [png] }),
    },
  );
  assert.ok(JSON.stringify(requests[1].messages).includes(png));
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
});
