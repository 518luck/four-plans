// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  blogHeadings,
  outlineRows,
  headingSelection,
  selectedHeading,
} from "../src/blogHeadings.ts";

test("文章目录按正文顺序保留同名标题、层级和源码位置", () => {
  const text =
    "一级\n===\n\n## **重复** ###\n\n### [重复](https://example.com)\n\n###### 末级";
  assert.deepEqual(blogHeadings(text.replaceAll("\n", "\r\n")), [
    { level: 1, label: "一级", from: 0, index: 0 },
    { level: 2, label: "重复", from: text.indexOf("## **"), index: 1 },
    { level: 3, label: "重复", from: text.indexOf("### ["), index: 2 },
    { level: 6, label: "末级", from: text.indexOf("######"), index: 3 },
  ]);
});

test("代码、引用和列表里的标题不进入文章目录，空标题仍占据可视化位置", () => {
  const text = "~~~md\n# 示例\n~~~\n\n> ## 引用\n\n- ### 列表\n\n#\n\n普通段落";
  assert.deepEqual(blogHeadings(text), []);
  assert.deepEqual(blogHeadings(text + "\n\n## 正文"), [
    { level: 2, label: "正文", from: text.length + 2, index: 1 },
  ]);
});

test("增删前面的章节后高亮仍属于 B，删除 B 后不转移给 C", () => {
  const before = blogHeadings("## A\n## B\n## C");
  const selection = headingSelection(before, before[1]);
  for (const prefix of ["## 新增\n## A\n", ""]) {
    const after = blogHeadings(prefix + "## B\n## C");
    assert.equal(selectedHeading(after, selection)?.label, "B");
  }
  assert.equal(
    selectedHeading(blogHeadings("## A\n## C"), selection),
    undefined,
  );
});

test("同名标题按层级和出现顺序区分，无法确定原章节时清除高亮", () => {
  const before = blogHeadings("## 重复\n### 重复\n## 重复");
  const selection = headingSelection(before, before[2]);
  const after = blogHeadings("# 前言\n## 重复\n### 重复\n## 重复");
  assert.equal(selectedHeading(after, selection), after[3]);
  assert.equal(selectedHeading(after.slice(0, 3), selection), undefined);
});

test("右侧大纲按实际父级缩进，跨级与同名章节可独立折叠", () => {
  const headings = blogHeadings(
    "## 章\n#### 节\n##### 小节\n### 另一节\n## 章\n### 节",
  );
  const rows = outlineRows(headings);
  const [first, child, , , second] = rows;
  assert.notEqual(first.key, second.key);
  assert.deepEqual(
    rows.map((row) => row.ancestors),
    [[], [first.key], [first.key, child.key], [first.key], [], [second.key]],
  );
  assert.deepEqual(
    rows.filter((row) => row.branch).map((row) => row.heading.index),
    [0, 1, 4],
  );
  assert.deepEqual(
    rows
      .filter((row) => !row.ancestors.includes(first.key))
      .map((row) => row.heading.index),
    [0, 4, 5],
  );
});
