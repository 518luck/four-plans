// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { edits, applyEdits } from "../../shared/blogDiff.ts";

test("中文和 emoji 的多处改动保留原文之间的未改部分", () => {
  const before = "🌻好天气\r\n一起出去吧！";
  const after = "🌿好天气\r\n一起散步吧！";
  const changes = edits(before, after);
  assert.deepEqual(changes, [
    [0, 2, "🌿"],
    [9, 2, "散步"],
  ]);
  assert.equal(applyEdits(before, changes), after);
  assert.deepEqual(edits(before, before), []);
});

test("新增、删除、长段落重写和换行均能精确回放", () => {
  for (const [a, b] of [
    ["", "开头\n结尾"],
    ["\r\n空行\n", "\n空行\r\n"],
    ["a".repeat(32000), "b".repeat(32000)],
    ["🌿" + "😀".repeat(500) + "🌿", "🌿" + "😃".repeat(500) + "🌿"],
    ["共同前缀" + "x".repeat(500), "共同前缀"],
    ["正文", "正文" + "新段落".repeat(1000)],
  ]) {
    assert.equal(applyEdits(a, edits(a, b)), b);
    assert.equal(applyEdits(b, edits(b, a)), a);
  }
});

test("长文同时改开头和结尾，不重复存储中间未改的句子", () => {
  const original = "夏日湖边的游记。".repeat(3500);
  const updated = "新标题" + original + "结尾".repeat(150);
  const changes = edits(original, updated);
  assert.equal(applyEdits(original, changes), updated);
  assert.equal(applyEdits(updated, edits(updated, original)), original);
  assert(JSON.stringify(changes).length < 400);
});
