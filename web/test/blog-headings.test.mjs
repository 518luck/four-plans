import assert from "node:assert/strict";
import test from "node:test";
import { blogHeadings } from "../src/blogHeadings.ts";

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
