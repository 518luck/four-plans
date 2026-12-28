// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { changedTagIds, groupTagRelations } from "../src/tags.ts";

test("计划和博客只在选中标签的集合变化时才需要保存", () => {
  const tags = [{ id: "a" }, { id: "b" }];
  assert.equal(changedTagIds([], [], tags), undefined);
  assert.equal(changedTagIds(["a", "b"], ["b", "a"], tags), undefined);
  assert.deepEqual(changedTagIds(["a"], ["b"], tags), ["b"]);
  assert.deepEqual(changedTagIds([], ["a"], tags), ["a"]);
  assert.deepEqual(changedTagIds(["a"], [], tags), []);
});

test("草稿只提交当前分类中仍存在的标签，标签未加载时保留服务端关联", () => {
  const tags = [{ id: "keep" }];
  assert.deepEqual(changedTagIds([], ["deleted", "keep"], tags), ["keep"]);
  assert.equal(changedTagIds(["deleted"], [], tags), undefined);
  assert.deepEqual(changedTagIds(["keep"], ["deleted"], tags), []);
  assert.equal(changedTagIds(["keep"], []), undefined);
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
