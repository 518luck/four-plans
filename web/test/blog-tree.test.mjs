// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { blogTree, entryKey, entryLabel } from "../src/blogTree.ts";

const folder = { id: 1, name: "资料", parentId: null };
const subfolder = { id: 2, name: "开发", parentId: 1 };
const root = { id: 1, title: "专题", folderId: 2, parentId: null };
const child = { id: 2, title: "入门", folderId: null, parentId: 1 };
const leaf = { id: 3, title: "实践", folderId: null, parentId: 2 };
const peer = { id: 4, title: "总结", folderId: null, parentId: 1 };
const other = { id: 5, title: "独立文章", folderId: null, parentId: null };
const folders = [folder, subfolder];
const posts = [leaf, child, peer, root, other];

test("在搜索结果中按目录和标签筛选，保留文章顺序和完整目录", () => {
  const tree = blogTree(folders, posts);
  const results = [
    { ...other, tagIds: ["read"] },
    { ...leaf, tagIds: ["ideas", "read"] },
    { ...root, tagIds: [] },
    { ...peer, tagIds: ["read"] },
  ];
  assert.deepEqual(tree.filterPosts(results, undefined, "all"), results);
  assert.deepEqual(tree.filterPosts(results, folder, "read"), [
    results[1],
    results[3],
  ]);
  assert.deepEqual(tree.filterPosts(results, subfolder, "none"), [results[2]]);
  assert.deepEqual(tree.filterPosts(results, undefined, "ideas"), [results[1]]);
  assert.deepEqual(tree.filterPosts(results, folder, "other"), []);
  assert.deepEqual(tree.childrenOf(root), [child, peer]);
});

test("编号相同的文章和文件夹独立展开，子文章继承上层路径，删除范围包含每一层", () => {
  const tree = blogTree(folders, posts);
  assert.notEqual(entryKey(folder), entryKey(root));
  assert.deepEqual(tree.childrenOf(null), [folder, other]);
  assert.deepEqual(tree.childrenOf(subfolder), [root]);
  assert.deepEqual(tree.childrenOf({ ...root }), [child, peer]);
  assert.deepEqual(tree.trail(tree.parent(leaf)).map(entryLabel), [
    "资料",
    "开发",
    "专题",
    "入门",
  ]);
  assert.deepEqual(tree.descendants(root.id), [
    { post: child, depth: 1 },
    { post: leaf, depth: 2 },
    { post: peer, depth: 1 },
  ]);
  assert.deepEqual(tree.descendants(child.id), [{ post: leaf, depth: 1 }]);
  assert.deepEqual(tree.descendants(leaf.id), []);
});

test("目录和文章的移动目标排除当前位置、自身和后代，文件夹只能放进文件夹或顶层", () => {
  const tree = blogTree(folders, posts);
  for (const to of [root, child, leaf, peer, { ...subfolder }])
    assert.equal(tree.canMove(root, to), false);
  for (const to of [root, child, leaf, peer, other, folder, subfolder, null])
    assert.equal(tree.canMove(folder, to), false);
  for (const to of [folder, other, null])
    assert.equal(tree.canMove(root, to), true);
  assert.equal(tree.canMove(subfolder, null), true);
  assert.equal(tree.canMove(leaf, root), true);
  assert.equal(tree.canMove(child, subfolder), true);
  const moved = blogTree(folders, [
    { ...root, folderId: null, parentId: other.id },
    child,
    leaf,
    peer,
    other,
  ]);
  assert.deepEqual(moved.trail(leaf).map(entryLabel), [
    "独立文章",
    "专题",
    "入门",
    "实践",
  ]);
  assert.deepEqual(
    moved.descendants(other.id).map(({ post }) => post.id),
    [1, 2, 3, 4],
  );
});
