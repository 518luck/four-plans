import assert from "node:assert/strict";
import { test } from "node:test";
import { zipSync, unzipSync } from "fflate";
import { fixture } from "./fixture.mjs";
import { disableChatTitles } from "./chat-fixture.mjs";

const path = "/api/chat/skills";
const preview = path + "/preview";
const detail = path + "/package?name=report";
const markdown = `---
name: report
description: 根据记录整理周报
license: MIT
compatibility: Python 3
metadata:
  author: Ada
  version: "1.0"
allowed-tools: Read Bash(python:*)
---
先阅读 [周报模板](references/template.md)，再填写报告。
`;
const packets = {
  "SKILL.md": Buffer.from(markdown),
  "references/template.md": Buffer.from("仅在读取模板时出现的内容"),
  "assets/nested/图.png": Buffer.from([137, 80, 78, 71, 0, 255]),
  "scripts/run.py": Buffer.from('raise Exception("只读脚本")'),
  "terms.txt": Buffer.from("other"),
};
function packaged(prefix = "report/") {
  return zipSync(
    Object.fromEntries(
      Object.entries(packets).map(([k, v]) => [prefix + k, v]),
    ),
  );
}
const asZip = { "Content-Type": "application/zip" };
async function ok(res) {
  assert.equal(res.status, 200, await res.clone().text());
  return res.json();
}

test("the editor creates and edits whole packages without overwriting another skill", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const { files } = await ok(await f.send("POST", preview, packaged(), asZip));
  const create = { markdown, files, originalName: null };
  const saved = await ok(await f.send("PUT", path, create));
  assert.equal(saved.enabled, true);
  await ok(await f.send("PATCH", path, { name: "report", enabled: false }));
  const before = await ok(await f.send("GET", detail));
  assert.equal(before.files.length, 4);
  const next = markdown.replace("整理周报", "撰写报告");
  const moved = {
    path: "references/new.md",
    base64: Buffer.from("新版").toString("base64"),
  };
  const duplicate = await f.send("PUT", path, {
    ...create,
    markdown: next,
    files: [moved, ...files],
  });
  assert.equal(duplicate.status, 409);
  assert.deepEqual(await ok(await f.send("GET", detail)), before);
  const image = files.find((file) => file.path.endsWith(".png"));
  const update = {
    originalName: "report",
    markdown: next,
    files: [image, moved],
  };
  assert.deepEqual(await ok(await f.send("PUT", path, update)), {
    name: "report",
    description: "根据记录撰写报告",
    enabled: false,
  });
  const reopened = await ok(await f.send("GET", detail));
  assert.deepEqual(reopened.files, update.files);
  assert.equal(reopened.markdown, next);
  assert.deepEqual(
    (await ok(await f.send("GET", path))).skills.map((s) => s.name),
    ["report"],
  );
});

test("renaming a skill moves the edited package, keeps its switch and changes its ZIP root", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const { files } = await ok(await f.send("POST", preview, packaged(), asZip));
  await ok(await f.send("PUT", path, { markdown, files, originalName: null }));
  await ok(await f.send("PATCH", path, { name: "report", enabled: false }));
  const updated = markdown
    .replace("name: report", "name: weekly")
    .replace("整理周报", "生成周报");
  const nextFiles = files
    .filter((file) => file.path !== "terms.txt")
    .sort((a, b) => a.path.localeCompare(b.path));
  const saved = await ok(
    await f.send("PUT", path, {
      originalName: "report",
      markdown: updated,
      files: nextFiles,
    }),
  );
  assert.deepEqual(saved, {
    name: "weekly",
    description: "根据记录生成周报",
    enabled: false,
  });
  assert.deepEqual(await ok(await f.send("GET", path)), { skills: [saved] });
  assert.equal((await f.send("GET", detail)).status, 404);
  const url = path + "/package?name=weekly";
  const reopened = await ok(await f.send("GET", url));
  assert.equal(reopened.markdown, updated);
  assert.deepEqual(reopened.files, nextFiles);
  const download = await f.send("GET", url + "&download=1");
  const zip = unzipSync(new Uint8Array(await download.arrayBuffer()));
  assert.equal(Buffer.from(zip["weekly/SKILL.md"]).toString(), updated);
  assert.deepEqual(
    Buffer.from(zip["weekly/assets/nested/图.png"]),
    packets["assets/nested/图.png"],
  );
  assert.equal(Object.keys(zip).length, nextFiles.length + 1);
  assert.deepEqual(
    await ok(await f.send("PATCH", path, { name: "weekly", enabled: true })),
    { ...saved, enabled: true },
  );

  for (const stale of [
    markdown,
    markdown.replace("name: report", "name: another"),
  ]) {
    const response = await f.send("PUT", path, {
      originalName: "report",
      markdown: stale,
      files,
    });
    assert.equal(response.status, 404);
  }
  assert.deepEqual(
    (await ok(await f.send("GET", path))).skills.map((s) => s.name),
    ["weekly"],
  );
});

test("a rename conflict leaves both skills and their files untouched", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const { files } = await ok(await f.send("POST", preview, packaged(), asZip));
  await ok(await f.send("PUT", path, { markdown, files }));
  const other = markdown.replace("name: report", "name: other");
  await ok(await f.send("PUT", path, { markdown: other, files: [files[0]] }));
  const otherUrl = path + "/package?name=other";
  const source = await ok(await f.send("GET", detail));
  const target = await ok(await f.send("GET", otherUrl));
  for (const attachments of [[], files]) {
    const conflict = await f.send("PUT", path, {
      originalName: "report",
      markdown: other + "新内容",
      files: attachments,
    });
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).code, "skill_exists");
  }
  assert.deepEqual(await ok(await f.send("GET", detail)), source);
  assert.deepEqual(await ok(await f.send("GET", otherUrl)), target);
});

test("ZIP and Markdown preview are read-only, replace exactly the reviewed package, and export every byte", async (t) => {
  const f = await fixture(t);
  const zip = packaged();
  assert.equal((await f.send("POST", preview, zip, asZip)).status, 401);
  assert.equal((await f.send("GET", detail)).status, 401);
  await f.setup();
  const local = await ok(
    await f.send("POST", preview, Buffer.from(markdown), {
      "Content-Type": "text/markdown",
    }),
  );
  assert.equal(local.markdown, markdown);
  assert.deepEqual(local.files, []);
  const skill = await ok(await f.send("POST", preview, zip, asZip));
  const namedZip = await ok(
    await f.send("POST", preview, zip, {
      "Content-Type": "Application/ZIP; name=report.zip",
    }),
  );
  assert.deepEqual(namedZip, skill);
  assert.equal(skill.compatibility, "Python 3");
  assert.equal(skill.allowedTools, "Read Bash(python:*)");
  assert.equal(skill.license, "MIT");
  assert.deepEqual(skill.metadata, { author: "Ada", version: "1.0" });
  assert.equal(skill.directory, "report");
  assert.equal(skill.files.length, 4);
  assert.equal((await f.send("GET", detail)).status, 404);
  const { files } = skill;
  const saved = await ok(await f.send("PUT", path, { markdown, files }));
  assert.deepEqual(saved, {
    name: "report",
    description: "根据记录整理周报",
    enabled: true,
  });
  await ok(await f.send("PATCH", path, { name: "report", enabled: false }));
  const exported = await f.send("GET", detail + "&download=1");
  assert.equal(exported.headers.get("Content-Type"), "application/zip");
  const out = unzipSync(new Uint8Array(await exported.arrayBuffer()));
  assert.equal(Object.keys(out).length, 5);
  for (const [name, value] of Object.entries(packets))
    assert.deepEqual(Buffer.from(out["report/" + name]), value);
  assert.equal(
    (
      await f.send("POST", path, {
        name: "report",
        description: "other",
        instructions: "X",
      })
    ).status,
    409,
  );
  const before = await ok(await f.send("GET", detail));
  assert.equal(before.files.length, 4);
  assert.equal(before.markdown, markdown);
  for (const invalid of [
    [...files, files[0]],
    [{ path: "SKILL.md", base64: "" }],
    [{ path: "nested/SKILL.md", base64: "" }],
    [{ path: "../x", base64: "" }],
    [{ path: "x", base64: "!" }],
    null,
  ]) {
    assert.equal(
      (
        await f.send("PUT", path, {
          markdown: markdown + "different",
          files: invalid,
        })
      ).status,
      400,
    );
  }
  assert.deepEqual(await ok(await f.send("GET", detail)), before);
  const updated = await ok(
    await f.send("PUT", path, { markdown, files: [files[0]] }),
  );
  assert.equal(updated.enabled, false);
  assert.deepEqual((await ok(await f.send("GET", detail))).files, [files[0]]);
  await ok(await f.send("PUT", path, { markdown }));
  assert.deepEqual((await ok(await f.send("GET", detail))).files, []);
});

test("ZIP preview rejects invalid roots, paths, invalid metadata and oversized packages", async (t) => {
  const f = await fixture(t);
  await f.setup();
  for (const entries of [
    { x: Buffer.from("no skill") },
    { "a/SKILL.md": packets["SKILL.md"], "b/SKILL.md": packets["SKILL.md"] },
    { ...packets, "../outside": Buffer.from("invalid") },
    { ...packets, "/absolute": Buffer.from("bad") },
    { "SKILL.md": Buffer.from(markdown.replace("Python 3", "x".repeat(501))) },
    { "SKILL.md": Buffer.from([255, 254]) },
  ])
    assert.equal(
      (await f.send("POST", preview, zipSync(entries), asZip)).status,
      400,
    );
  const many = Object.fromEntries(
    Array.from({ length: 256 }, (_, i) => ["ref/" + i, Buffer.from("")]),
  );
  assert.equal(
    (await f.send("POST", preview, zipSync({ ...packets, ...many }), asZip))
      .status,
    413,
  );
  const root = await ok(await f.send("POST", preview, packaged(""), asZip));
  assert.equal(root.name, "report");
});

test("load_skill discloses paths on activation, then reads only the selected text file of an enabled skill", async (t) => {
  const requests = [];
  let wanted;
  const f = await fixture(t, {
    outboundService: async (req) => {
      const body = await req.json();
      requests.push(body);
      const toolCount = body.messages.filter((m) => m.role === "tool").length;
      const delta =
        toolCount === 2
          ? { content: "已完成" }
          : {
              tool_calls: [
                {
                  index: 0,
                  id: "call_" + toolCount,
                  type: "function",
                  function: {
                    name: "load_skill",
                    arguments: JSON.stringify({
                      name: "weekly",
                      path: toolCount === 0 ? undefined : wanted,
                    }),
                  },
                },
              ],
            };
      const chunk = {
        id: "reply",
        model: "fixture-model",
        choices: [
          {
            index: 0,
            delta,
            finish_reason: toolCount === 2 ? "stop" : "tool_calls",
          },
        ],
      };
      return new Response(
        "data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const { files } = await ok(await f.send("POST", preview, packaged(), asZip));
  await ok(await f.send("PUT", path, { markdown, files }));
  await ok(
    await f.send("PUT", path, {
      originalName: "report",
      markdown: markdown.replace("name: report", "name: weekly"),
      files,
    }),
  );
  const model = "fixture-model";
  await ok(
    await f.send("PUT", "/api/settings/llm-providers", {
      id: "fixture",
      name: "测试",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl: "https://chat.local.test",
      defaultModel: model,
    }),
  );
  async function ask(resource) {
    requests.length = 0;
    wanted = resource;
    await ok(
      await f.send("POST", "/api/chat/send", {
        providerId: "fixture",
        model,
        content: "整理周报",
        includeContext: false,
      }),
    );
    assert.equal(requests.length, 3);
    assert.doesNotMatch(
      JSON.stringify(requests[0]),
      /template\.md|仅在读取模板/,
    );
    assert.match(requests[1].messages.at(-1).content, /scripts\/run.py/);
    assert.doesNotMatch(JSON.stringify(requests[1]), /仅在读取模板|只读脚本/);
    return requests[2].messages.at(-1).content;
  }
  assert.equal(
    await ask("./references/template.md"),
    "仅在读取模板时出现的内容",
  );
  assert.match(await ask("assets/nested/图.png"), /二进制/);
  assert.match(await ask("../other"), /找不到/);
  assert.equal(
    await ask("scripts/run.py"),
    packets["scripts/run.py"].toString(),
  );
});
