import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { fixture, origin } from "./fixture.mjs";
import { completion, disableChatTitles } from "./chat-fixture.mjs";

// Keep the production Worker, Pi loop, D1 and download routes. Replace only the
// external model and Docker execution boundary for the Miniflare regression.
async function setup(t, steps, frontmatter = "") {
  const requests = [];
  const f = await fixture(t, {
    script:
      (await readFile(
        new URL("../.wrangler/test-worker/index.js", import.meta.url),
        "utf8",
      )) +
      `
    import { DurableObject as BaseBox } from "cloudflare:workers";
    export class Box extends BaseBox {
      async run(pack,job) {
        if(!pack.files.some(f=>f.path===job.scripts[0].path))throw Error("missing script");
        if(job.files[0].content==="short")return {error:"篇幅不足",log:[],output:[]};
        return {output:job.outputs.map(name=>({name,data:new TextEncoder().encode(name.endsWith(".md")?job.files[0].content:"png")})),log:["检查通过"]};
      }
    }`,
    durableObjects: { SKILL_SANDBOX: "Box" },
    outboundService: async (req) => {
      const body = await req.json();
      const call = steps[requests.length];
      requests.push(body);
      return completion("已完成", body, call ? [call] : []);
    },
  });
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
  });
  assert.equal(provider.status, 200);
  const saved = await f.send("PUT", "/api/chat/skills", {
    markdown: `---\nname: author\ndescription: 写文章\n${frontmatter}---\n写成稿后校验。`,
    files: [{ path: "scripts/check.py", base64: btoa("print(1)") }],
  });
  assert.ok(saved.ok);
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
      scripts: [{ path: "scripts/check.py", args: [name] }],
      outputs: [name, "cover.png"],
    },
  };
}
test("skill results are downloadable after a failed check and repair, and cascade with the chat", async (t) => {
  const { f, requests, session, assistantMessage } = await setup(t, [
    activate,
    run("short"),
    run("正文"),
  ]);
  assert.equal(requests[0].max_tokens, 8192);
  const tool = requests[0].tools.find((t) => t.function.name === "run_skill");
  assert.match(tool.function.description, /自动.*打包下载 ZIP/);
  assert.match(tool.function.description, /无需.*压缩脚本/);
  assert.doesNotMatch(requests[2].messages.at(-1).content, /打包下载 ZIP/);
  assert.match(requests[3].messages.at(-1).content, /打包下载 ZIP/);
  assert.match(requests[2].messages.at(-1).content, /篇幅不足/);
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
  assert.equal(new TextDecoder().decode(entries["cover.png"]), "png");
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

test("the model must supply a .png filename before a render can start", async (t) => {
  const badCover = run("正文");
  badCover.args.render = {
    template: "assets/cover.html",
    replacements: [],
    name: "cover",
  };
  const { requests, assistantMessage } = await setup(t, [activate, badCover]);
  assert.match(requests[2].messages.at(-1).content, /Validation failed/);
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
});

test("a skill can opt out of model activation and execution", async (t) => {
  const { requests, assistantMessage } = await setup(
    t,
    [activate, run("正文")],
    "disable-model-invocation: true\n",
  );
  assert.match(requests[1].messages.at(-1).content, /禁止模型自主调用/);
  assert.match(requests[2].messages.at(-1).content, /请先用 load_skill/);
  assert.doesNotMatch(assistantMessage.content, /artifacts/);
});
