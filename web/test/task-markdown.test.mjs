// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { joinTaskMarkdown, splitTaskMarkdown } from "../src/taskMarkdown.ts";

test("plan editor uses the first written line as the title and keeps the body Markdown", () => {
  const notes = "- [ ] 核对资料\n\n> 补充说明";
  assert.deepEqual(splitTaskMarkdown(`\n\n# **准备材料**\n\n${notes}`), {
    title: "准备材料",
    notes,
  });
  assert.deepEqual(splitTaskMarkdown("汇报进度"), {
    title: "汇报进度",
    notes: "",
  });
});

test("existing plan titles remain literal text in the shared Markdown editor", () => {
  const notes = "- 保留已有正文\r\n- **保留排版**";
  for (const title of [
    "1. 排期",
    "# 示例 **常量**",
    "资源 [链接] &copy;",
    "---",
    "验收 https://example.com/a_b?next=one-two&v=1",
    "确认 ==结论==",
  ]) {
    assert.deepEqual(splitTaskMarkdown(joinTaskMarkdown(title, notes)), {
      title,
      notes,
    });
  }
});

test("the visual editor receives bare URLs without escape characters when editing notes", () => {
  for (const url of [
    "https://example.com/a_b?next=one-two&v=1",
    "http://example.com/_path_",
    "www.example.com/a_b",
  ]) {
    const title = `验收 ${url} **重点**`;
    const markdown = joinTaskMarkdown(title, "备注");
    assert.ok(markdown.includes(url));
    assert.deepEqual(splitTaskMarkdown(markdown + "已更新"), {
      title,
      notes: "备注已更新",
    });
  }
});
