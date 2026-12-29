import assert from "node:assert/strict";
import { test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
    assert.equal(list.querySelectorAll("li").length, 5);
    for (const name of ["Word", "Excel", "PPT", "PDF"])
      assert.ok(list.textContent.includes(name), name);
    assert.ok(
      list.querySelector('button[aria-label="查看四格计划使用手册"]'),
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
