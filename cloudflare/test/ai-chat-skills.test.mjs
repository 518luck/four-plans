import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "vitest";
import { completion, disableChatTitles } from "./chat-fixture.mjs";
import { applyMigration, fixture } from "./fixture.mjs";

const skillsPath = "/api/chat/skills";
const productRoot = new URL("../skills/four-plans/", import.meta.url);

async function json(f, method, path, body, expected = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, expected, await response.clone().text());
  return response.json();
}

test("产品技能只读，个人技能创建、导入和改名都不能覆盖它", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const name = "four-plans";
  const markdown = await readFile(new URL("SKILL.md", productRoot), "utf8");
  const user = {
    name: "meeting",
    description: "会议",
    instructions: "整理纪要",
  };
  const saved = await json(f, "POST", skillsPath, user, 201);
  await json(f, "POST", skillsPath, { ...user, name }, 409);
  await json(f, "PUT", skillsPath, { markdown }, 409);
  await json(f, "PUT", skillsPath, { markdown, originalName: user.name }, 409);
  await json(f, "PATCH", skillsPath, { name, enabled: false }, 404);
  assert.deepEqual(await json(f, "GET", skillsPath), { skills: [saved] });
});

test("登录后可查看四格计划完整技能文件，包含 YAML 和全部手册章节", async (t) => {
  const f = await fixture(t);
  const path = skillsPath + "/builtin?name=four-plans";
  await json(f, "GET", path, undefined, 401);
  await f.setup();
  const { markdown, files } = await json(f, "GET", path);
  assert.equal(
    markdown,
    await readFile(new URL("SKILL.md", productRoot), "utf8"),
  );
  const chapters = await readdir(new URL("references/", productRoot));
  assert.deepEqual(
    files.map((file) => file.path).sort(),
    chapters.map((name) => "references/" + name).sort(),
  );
  for (const file of files)
    assert.equal(
      Buffer.from(file.base64, "base64").toString("utf8"),
      await readFile(new URL(file.path, productRoot), "utf8"),
      file.path,
    );
  assert.deepEqual(await json(f, "GET", skillsPath), { skills: [] });
});

test("多云和普通聊天均能按目录读取同一份手册，一次只发请求的章节", async (t) => {
  const name = "four-plans";
  const requests = [];
  const calls = [];
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      const args = calls.shift();
      return completion(
        "已查阅",
        body,
        args ? [{ name: "skill", args }] : [],
      );
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const binding = { providerId: "fixture", model: "fixture-model" };
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: binding.model,
  });
  const send = (space) =>
    json(f, "POST", "/api/chat/send", {
      ...binding,
      space,
      content: "怎么调计划星级？",
    });
  calls.push({ name }, { name, path: "references/plans.md" });
  const turn = await send("mascot");
  assert.equal(turn.assistantMessage.content, "已查阅");
  assert.equal(requests.length, 3);
  const [initial, loaded, answer] = requests;
  assert.match(initial.messages[0].content, /"name":"four-plans"/);
  assert.doesNotMatch(
    JSON.stringify(initial),
    /references\/|set_plan_importance/,
  );
  const directory = loaded.messages.at(-1).content;
  const files = await readdir(new URL("references/", productRoot));
  for (const file of files)
    assert.ok(directory.includes("references/" + file), file);
  assert.doesNotMatch(directory, /set_plan_importance/);
  assert.equal(
    answer.messages.at(-1).content,
    await readFile(new URL("references/plans.md", productRoot), "utf8"),
  );
  assert.equal(
    answer.tools.some((tool) => tool.function.name === "set_plan_importance"),
    false,
  );
  calls.push({ name, path: "references/../SKILL.md" });
  await send("chat");
  assert.match(requests.at(-1).messages.at(-1).content, /找不到该文件/);
  for (const file of files) {
    const path = "references/" + file;
    calls.push({ name, path });
    await send("chat");
    assert.equal(
      requests.at(-1).messages.at(-1).content,
      await readFile(new URL(path, productRoot), "utf8"),
      path,
    );
  }
});

test("SKILL.md import validates YAML, preserves Markdown and lists only metadata", async (t) => {
  const f = await fixture(t);
  const markdown = [
    "\uFEFF---",
    "name: weekly-review",
    "description: >-",
    "  把工作记录整理成周报。",
    "  适合回顾周目标。",
    "metadata:",
    '  version: "1.0"',
    "---",
    "# 汇总",
    "先归纳交付，再列出待跟进事项。",
  ].join("\r\n");
  await json(f, "GET", skillsPath, undefined, 401);
  await json(f, "PUT", skillsPath, { markdown }, 401);
  await f.setup();
  assert.deepEqual(await json(f, "GET", skillsPath), { skills: [] });

  for (const invalid of [
    "name: weekly-review",
    "---\nname: weekly-review\n---\n缺少说明。",
    "---\nname: weekly--review\ndescription: 整理周报\n---\n归纳交付。",
    "---\nname: weekly-review\nname: duplicate\ndescription: 整理周报\n---\n归纳交付。",
  ]) {
    await json(f, "PUT", skillsPath, { markdown: invalid }, 400);
  }
  const imported = await json(f, "PUT", skillsPath, { markdown });
  assert.deepEqual(imported, {
    name: "weekly-review",
    description: "把工作记录整理成周报。 适合回顾周目标。",
    enabled: true,
  });
  const stored = () =>
    f.db.prepare("SELECT markdown FROM ai_chat_skills").first("markdown");
  assert.equal(await stored(), markdown);
  assert.deepEqual(await json(f, "GET", skillsPath), { skills: [imported] });
  assert.ok(
    !(await json(f, "GET", "/api/chat/roles")).roles.some(
      ({ name }) => name === imported.name,
    ),
  );

  const updated = markdown.replace("先归纳交付", "先归纳成果");
  await json(f, "PUT", skillsPath, { markdown: updated });
  assert.equal(await stored(), updated);
  assert.deepEqual(await json(f, "GET", skillsPath), { skills: [imported] });
});

test("creating a skill saves reusable SKILL.md and preserves an existing skill with the same name", async (t) => {
  const f = await fixture(t);
  const input = {
    name: "meeting-notes",
    description: "整理会议：记录结论。\n---\n适合会后复盘。",
    instructions: "# 会议纪要\n\n- 按主题列出决定和行动项。\n",
  };
  await json(f, "POST", skillsPath, input, 401);
  await f.setup();
  await json(f, "POST", skillsPath, { ...input, name: "Meeting Notes" }, 400);

  const created = await json(f, "POST", skillsPath, input, 201);
  assert.deepEqual(created, {
    name: input.name,
    description: input.description,
    enabled: true,
  });
  const stored = () =>
    f.db.prepare("SELECT markdown FROM ai_chat_skills").first("markdown");
  const markdown = await stored();
  assert.match(markdown, /^---\nname: meeting-notes\n/);
  assert.ok(markdown.endsWith(input.instructions));

  const conflict = await json(
    f,
    "POST",
    skillsPath,
    { ...input, instructions: "不同的指令。" },
    409,
  );
  assert.equal(conflict.code, "skill_exists");
  assert.equal(await stored(), markdown);
  assert.deepEqual(await json(f, "PUT", skillsPath, { markdown }), created);
  assert.deepEqual(await json(f, "GET", skillsPath), { skills: [created] });
});

test("existing skills stay enabled on upgrade and imports keep each switch", async (t) => {
  const f = await fixture(t, {}, 33);
  const markdown = "---\nname: notes\ndescription: 做笔记\n---\n记下要点";
  await f.db
    .prepare(
      "INSERT INTO ai_chat_skills(name,description,markdown) VALUES('notes','做笔记',?)",
    )
    .bind(markdown)
    .run();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0034_ai_chat_skill_enabled.sql", import.meta.url),
      "utf8",
    ),
  );
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0043_ai_chat_skill_files.sql", import.meta.url),
      "utf8",
    ),
  );
  const change = (body, status) => json(f, "PATCH", skillsPath, body, status);
  const off = { name: "notes", enabled: false };
  await change(off, 401);
  await f.setup();
  const { skills } = await json(f, "GET", skillsPath);
  assert.deepEqual(skills, [
    { name: "notes", description: "做笔记", enabled: true },
  ]);
  await change({ name: "missing", enabled: true }, 404);
  await change({ name: "notes", enabled: "false" }, 400);
  assert.deepEqual(await change(off), { ...skills[0], enabled: false });
  const updated = await json(f, "PUT", skillsPath, {
    markdown: markdown.replace("做笔记", "整理要点"),
  });
  assert.deepEqual(updated, { ...off, description: "整理要点" });
  assert.deepEqual(await json(f, "GET", skillsPath), { skills: [updated] });
  assert.deepEqual(await change({ name: "notes", enabled: true }), {
    ...updated,
    enabled: true,
  });
});

test("the model sees the directory first and only receives the requested skill body", async (t) => {
  const requests = [];
  const model = "fixture-model";
  function stream(delta, reason) {
    const chunk = {
      id: "reply",
      model,
      choices: [{ index: 0, delta, finish_reason: reason }],
    };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    });
  }
  const f = await fixture(t, {
    outboundService: async (request) => {
      const body = await request.json();
      requests.push(body);
      const last = body.messages.at(-1);
      if (last.content === "纯文本模型") {
        if (body.tools?.length)
          return Response.json(
            {
              error: { message: "Tool calling is not supported by this model" },
            },
            { status: 400 },
          );
        return Response.json({
          choices: [{ message: { content: "普通回复。" } }],
        });
      }
      if (last.role === "tool")
        return stream({ content: "已整理周报。" }, "stop");
      return stream(
        {
          tool_calls: [
            {
              index: 0,
              id: "call_skill",
              type: "function",
              function: {
                name: "skill",
                arguments: '{"name":"weekly-review"}',
              },
            },
          ],
        },
        "tool_calls",
      );
    },
  });
  await f.setup();
  await disableChatTitles(f);
  const instructions = "# 周报\n- 先归纳交付。\n- 再列出待跟进事项。\n";
  await json(
    f,
    "POST",
    skillsPath,
    {
      name: "weekly-review",
      description: "把记录整理成周报。",
      instructions,
    },
    201,
  );
  await json(f, "PUT", skillsPath, {
    markdown:
      "---\nname: meeting-notes\ndescription: 整理会议纪要。\n---\n把决定和行动项分开。",
  });
  const binding = { providerId: "fixture", model };
  await json(f, "PUT", "/api/settings/llm-providers", {
    id: binding.providerId,
    name: "测试供应商",
    protocol: "openai",
    apiKey: "fixture-key",
    baseUrl: "https://chat.local.test",
    defaultModel: model,
  });
  const role = await json(
    f,
    "POST",
    "/api/chat/roles",
    {
      name: "写作教练",
      description: "帮助改进表达。",
      instructions: "请先指出文章的重点。",
    },
    201,
  );
  const send = (content, persona = role.id) =>
    json(f, "POST", "/api/chat/send", {
      ...binding,
      content,
      persona,
      includeContext: false,
    });
  await json(
    f,
    "POST",
    "/api/chat/send",
    { ...binding, content: "你好", persona: "weekly-review" },
    400,
  );
  const turn = await send("帮我整理周报");
  assert.equal(turn.session.persona, role.id);
  assert.equal(turn.assistantMessage.content, "已整理周报。");
  const [call] = turn.assistantMessage.toolCalls;
  assert.equal(call.skillName, "weekly-review");
  assert.equal("args" in call, false);
  const history = await json(f, "GET", "/api/chat/sessions/" + turn.session.id);
  assert.deepEqual(history.messages.at(-1).toolCalls, [call]);

  const [first, second] = requests;
  const system = first.messages[0].content;
  for (const value of [
    role.name,
    role.description,
    role.instructions,
    "weekly-review",
    "把记录整理成周报。",
    "meeting-notes",
    "整理会议纪要。",
  ])
    assert.ok(system.includes(value), value);
  assert.deepEqual(
    first.tools.map(({ function: tool }) => tool.name),
    ["skill"],
  );
  assert.ok(!JSON.stringify(first).includes("先归纳交付。"));
  assert.ok(!JSON.stringify(second.messages[0]).includes("先归纳交付。"));
  assert.equal(second.messages.at(-1).role, "tool");
  assert.match(
    second.messages.at(-1).content,
    /<skill_content name="weekly-review">/,
  );
  assert.ok(second.messages.at(-1).content.includes(instructions));
  assert.ok(!JSON.stringify(second).includes("把决定和行动项分开。"));

  await send("纯文本模型");
  assert.equal(requests.length, 4);
  assert.ok(!requests[3].tools?.length);
  assert.ok(requests[3].messages[0].content.includes(role.instructions));
  assert.ok(!requests[3].messages[0].content.includes("weekly-review"));

  await json(f, "PATCH", skillsPath, { name: "weekly-review", enabled: false });
  await send("尝试读取已停用的周报技能");
  assert.match(requests[4].messages[0].content, /meeting-notes/);
  assert.doesNotMatch(requests[4].messages[0].content, /weekly-review/);
  assert.match(requests[5].messages.at(-1).content, /请使用技能目录中的名称/);
  assert.doesNotMatch(JSON.stringify(requests[5]), /先归纳交付/);
});
