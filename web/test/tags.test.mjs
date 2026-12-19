import assert from "node:assert/strict";
import { test } from "node:test";
import { groupTagRelations, tagsChanged } from "../src/tags.ts";

test("计划和博客只在选中标签的集合变化时才需要保存", () => {
  assert.equal(tagsChanged([], []), false);
  assert.equal(tagsChanged(["a", "b"], ["b", "a"]), false);
  assert.equal(tagsChanged(["a"], ["b"]), true);
  assert.equal(tagsChanged([], ["a"]), true);
  assert.equal(tagsChanged(["a"], []), true);
});

test("标签详情按 ID 关联，计划按日期倒序，文章保留更新时间顺序", () => {
  const first = { id: "1", date: "2026-12-18", tagIds: ["plan"] };
  const second = { id: "2", date: "2026-12-19", tagIds: ["plan", "work"] };
  const posts = [
    { id: 2, title: "新文章", tagIds: ["blog", "ideas"] },
    { id: 1, title: "旧文章", tagIds: ["blog"] },
  ];
  const tasks = [first, second];
  const groups = groupTagRelations(tasks, posts);
  assert.deepEqual(groups.get("plan"), [second, first]);
  assert.deepEqual(groups.get("work"), [second]);
  assert.deepEqual(groups.get("blog"), posts);
  assert.deepEqual(groups.get("ideas"), [posts[0]]);
  assert.deepEqual(tasks, [first, second]);
});
