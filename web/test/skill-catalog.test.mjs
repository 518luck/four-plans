import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fireEvent, render, screen, within } from "@testing-library/react";
import Skills from "../src/AiChatSkillsPanel.tsx";

test("用户技能加载时可以查看和筛选五项只读内置技能", () => {
  function render(search) {
    return new DOMParser().parseFromString(
      renderToStaticMarkup(
        createElement(Skills, {
          visible: true,
          marketOpen: false,
          search,
          skillCatalog: { items: null },
        }),
      ),
      "text/html",
    );
  }

  const group = '[aria-label="内置技能"]';
  for (const search of ["", "内置技能"]) {
    const page = render(search);
    const headings = Array.from(
      page.querySelectorAll("h2"),
      (h) => h.textContent,
    );
    assert.ok(headings.includes("内置技能"));
    assert.ok(!headings.includes("系统技能"));
    assert.equal(page.querySelector('[aria-label="系统技能"]'), null);
    const list = page.querySelector(group);
    const cards = list.querySelectorAll("li");
    assert.equal(cards.length, 5);
    for (const card of cards)
      assert.equal(
        card.querySelector('[data-slot="badge"]').textContent,
        "Skill",
      );
    for (const name of ["Word", "Excel", "PPT", "PDF"])
      assert.ok(list.textContent.includes(name), name);
    assert.equal(
      list.querySelectorAll('button[aria-haspopup="dialog"]').length,
      5,
    );
    assert.equal(
      list.querySelector('[role="switch"], [aria-label^="编辑技能"]'),
      null,
    );
  }
  for (const [search, title] of [
    ["four-plans", "四格计划"],
    ["助手能力", "四格计划"],
    [" eXceL ", "Excel"],
    ["项目手册", "四格计划"],
  ]) {
    const cards = render(search).querySelectorAll(`${group} li`);
    assert.equal(cards.length, 1);
    assert.ok(cards[0].textContent.includes(title));
  }
  const missing = render("不存在的技能");
  assert.equal(missing.querySelector(group), null);
  assert.match(
    missing.querySelector('[role="status"]').textContent,
    /加载用户技能/,
  );
  assert.doesNotMatch(missing.documentElement.outerHTML, /没有匹配的结果/);
});

test.each([
  ["office-docx", "Word 文档"],
  ["office-pptx", "PPT 演示文稿"],
  ["office-xlsx", "Excel 表格"],
  ["office-pdf", "PDF 文档"],
])("点开 %s 只读取内置包，能查看指令和脚本，不受同名用户技能影响", async (name, title) => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      markdown: `---\nname: ${name.slice(7)}\ndescription: ${title}\n---\n内置包指令`,
      files: [{ path: "scripts/check.py", base64: btoa("print(42)") }],
    }),
  );
  render(
    createElement(Skills, {
      visible: true,
      search: "",
      skillCatalog: {
        items: [{ name, description: "我的技能", enabled: true }],
      },
    }),
  );
  assert.ok(screen.getByRole("button", { name: `编辑技能 ${name}` }));
  assert.equal(fetch.mock.calls.length, 0);
  fireEvent.click(screen.getByRole("button", { name: `查看内置技能 ${title}` }));
  const dialog = await screen.findByRole("dialog", { name: title });
  const details = within(dialog);
  const main = await details.findByLabelText("SKILL.md 内容");
  assert.ok(dialog.textContent.includes(`内置技能 · ${name} · 只读`));
  assert.match(main.textContent, /内置包指令/);
  assert.equal(main.getAttribute("contenteditable"), "false");
  fireEvent.click(details.getByRole("button", { name: "scripts/check.py" }));
  const script = await details.findByLabelText("scripts/check.py 内容");
  assert.equal(script.textContent, "print(42)");
  assert.equal(script.getAttribute("contenteditable"), "false");
  assert.equal(
    details.queryByRole("button", {
      name: /保存技能|新建文件|上传文件|文件操作|替换文件/,
    }),
    null,
  );
  assert.deepEqual(
    fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"]),
    [[`/api/chat/skills/builtin?name=${name}`, "GET"]],
  );
});
