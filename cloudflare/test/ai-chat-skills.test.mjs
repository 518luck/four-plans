import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";

const skillsPath = "/api/chat/skills";

async function json(f, method, path, body, expected = 200) {
  const response = await f.send(method, path, body);
  assert.equal(response.status, expected, await response.clone().text());
  return response.json();
}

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
                name: "load_skill",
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
    ["load_skill"],
  );
  assert.ok(!JSON.stringify(first).includes("先归纳交付。"));
  assert.ok(!JSON.stringify(second.messages[0]).includes("先归纳交付。"));
  assert.equal(second.messages.at(-1).role, "tool");
  assert.equal(second.messages.at(-1).content, instructions);
  assert.ok(!JSON.stringify(second).includes("把决定和行动项分开。"));

  await send("纯文本模型");
  assert.equal(requests.length, 4);
  assert.ok(!requests[3].tools?.length);
  assert.ok(requests[3].messages[0].content.includes(role.instructions));
  assert.ok(!requests[3].messages[0].content.includes("weekly-review"));
});
