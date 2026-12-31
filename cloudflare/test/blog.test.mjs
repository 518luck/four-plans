import assert from "node:assert/strict";
import { test } from "vitest";
import { fixture } from "./fixture.mjs";

function articleVersion({ tagIds, ...version }) {
  return version;
}

test("博客只对登录账号开放，升级后原有日记保持独立", async (t) => {
  const f = await fixture(t, {}, 63);
  await f.setup();
  const diary = await f.send("POST", "/api/diary", {
    date: "2026-10-12",
    content: "独立日记",
    requestId: crypto.randomUUID().replaceAll("-", ""),
  });
  assert.equal(diary.status, 201, await diary.clone().text());
  await f.migrateTo();
  const posts = await (await f.send("GET", "/api/blog")).json();
  assert.equal(posts.length, 3);
  assert.match(posts[0].title, /Tool/);
  assert.match(posts[1].title, /Agent/);
  assert.equal(posts[0].content, undefined);
  const article = await (
    await f.send("GET", "/api/blog/" + posts[0].id)
  ).json();
  assert.match(article.content, /read_plans/);
  assert.deepEqual(
    await (
      await f.send("GET", "/api/blog?q=" + encodeURIComponent("独立日记"))
    ).json(),
    [],
  );
  assert.equal(
    (await f.db.prepare("SELECT content FROM personal_diary_entries").first())
      .content,
    "独立日记",
  );
  assert.equal(
    (
      await f.send("DELETE", "/api/blog/" + article.id, {
        version: article.version,
      })
    ).status,
    204,
  );
  assert.equal((await (await f.send("GET", "/api/blog")).json()).length, 2);
});

test("博客保存 Markdown、搜索正文、版本校验和删除", async (t) => {
  const f = await fixture(t);
  const path = "/api/blog";
  assert.equal((await f.send("GET", path)).status, 401);
  assert.equal((await f.send("POST", path, {})).status, 401);
  await f.setup();
  const draft = {
    title: "  自己的笔记 ",
    content: "## Tool\n\n    Example_ABC%\n",
  };
  for (const invalid of [
    { title: " " },
    { content: " " },
    { title: "a".repeat(121) },
    { content: "b".repeat(32001) },
  ]) {
    assert.equal(
      (await f.send("POST", path, { ...draft, ...invalid })).status,
      400,
    );
  }
  const created = await f.send("POST", path, draft);
  assert.equal(created.status, 201, await created.clone().text());
  const post = await created.json();
  assert.equal(post.title, "自己的笔记");
  assert.equal(post.content, draft.content);
  const url = path + "/" + post.id;
  assert.deepEqual(await (await f.send("GET", url)).json(), post);
  const results = await (
    await f.send("GET", path + "?q=example_abc%25")
  ).json();
  assert.deepEqual(
    results.map((item) => item.id),
    [post.id],
  );
  const update = {
    ...draft,
    title: "编辑后",
    content: "新的内容",
    version: post.version,
  };
  const saved = await (await f.send("PUT", url, update)).json();
  assert.equal(saved.version, 2);
  assert.equal(saved.content, update.content);
  assert.equal((await f.send("PUT", url, update)).status, 409);
  assert.equal((await f.send("DELETE", url, { version: 1 })).status, 409);
  assert.deepEqual(await (await f.send("GET", url)).json(), saved);
  assert.equal((await f.send("DELETE", url, { version: 2 })).status, 204);
  assert.equal((await f.send("GET", url)).status, 404);
});

test("升级以原文章版本建立快照，首次保存保留原文", async (t) => {
  const f = await fixture(t, {}, 64);
  await f.setup();
  await f.db.prepare("UPDATE blog_posts SET version=50 WHERE id=1").run();
  const url = "/api/blog/1";
  const original = await f.db
    .prepare(
      "SELECT id, title, content, version, updated_at AS updatedAt FROM blog_posts WHERE id=1",
    )
    .first();
  await f.migrateTo();
  assert.deepEqual(await (await f.send("GET", url)).json(), {
    ...original,
    tagIds: [],
  });
  const saved = await (
    await f.send("PUT", url, {
      title: "新标题",
      content: original.content,
      version: 50,
    })
  ).json();
  assert.equal(saved.version, 51);
  const stored = await f.db
    .prepare(
      "SELECT snapshot FROM blog_post_revisions WHERE post_id=1 AND version=51",
    )
    .first();
  assert.equal(stored.snapshot, 0);
  assert.deepEqual(
    await (await f.send("GET", url + "/revisions/50")).json(),
    original,
  );
  assert.deepEqual(
    await (await f.send("GET", url + "/revisions/51")).json(),
    articleVersion(saved),
  );
  assert.equal((await f.send("GET", url + "/revisions/49")).status, 404);
});

test("博客每 50 版存一次快照，跨快照还原标题和 Markdown，重复保存不计版", async (t) => {
  const f = await fixture(t);
  for (const path of ["/api/blog/1/revisions", "/api/blog/1/revisions/1"]) {
    assert.equal((await f.send("GET", path)).status, 401);
  }
  await f.setup();
  const original = {
    title: "记录 📔",
    content: "前言\r\n" + "中间内容".repeat(1000) + "尾声🌍",
  };
  const first = await (await f.send("POST", "/api/blog", original)).json();
  const url = "/api/blog/" + first.id;
  const history = url + "/revisions";
  const versions = [first];
  for (let version = 1; version <= 51; version++) {
    const next = {
      title: "记录 📔 " + version,
      content: version + original.content + "！" + version,
      version,
    };
    const response = await f.send("PUT", url, next);
    assert.equal(response.status, 200, await response.clone().text());
    versions.push(await response.json());
  }
  const { results } = await f.db
    .prepare(
      "SELECT version, snapshot, length(payload) AS size FROM blog_post_revisions WHERE post_id=? ORDER BY version",
    )
    .bind(first.id)
    .all();
  assert.deepEqual(
    results.filter((r) => r.snapshot).map((r) => r.version),
    [1, 51],
  );
  assert(results.every((r) => r.snapshot || r.size < 100));
  for (const version of [1, 2, 49, 50, 51, 52]) {
    assert.deepEqual(
      await (await f.send("GET", history + "/" + version)).json(),
      articleVersion(versions[version - 1]),
    );
  }
  const latest = versions.at(-1);
  const unchanged = await (
    await f.send("PUT", url, {
      title: " " + latest.title + " ",
      content: latest.content,
      version: 52,
    })
  ).json();
  assert.deepEqual(unchanged, latest);
  assert.equal(
    (await f.send("PUT", url, { ...original, version: 51 })).status,
    409,
  );
  const restored = await (
    await f.send("PUT", url, { ...original, version: 52 })
  ).json();
  assert.deepEqual(restored, { ...latest, ...original, version: 53 });
  const list = await (await f.send("GET", history)).json();
  assert.deepEqual(
    list,
    [restored, ...versions.reverse()].map(({ version, updatedAt }) => ({
      version,
      updatedAt,
    })),
  );
  assert.deepEqual(
    await (await f.send("GET", history + "/52")).json(),
    articleVersion(latest),
  );
  assert.deepEqual(
    await (await f.send("GET", history + "/53")).json(),
    articleVersion(restored),
  );
  assert.equal((await f.send("GET", history + "/54")).status, 404);
  assert.equal((await f.send("DELETE", url, { version: 53 })).status, 204);
  assert.equal((await f.send("GET", history)).status, 404);
  assert.equal((await f.send("GET", history + "/1")).status, 404);
});

test("两个窗口同时修改同一版只有一条新历史，与保存结果一致", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const url = "/api/blog/1";
  const responses = await Promise.all(
    ["甲", "乙"].map((title) =>
      f.send("PUT", url, { title, content: title.repeat(32000), version: 1 }),
    ),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const saved = await responses.find((r) => r.ok).json();
  assert.deepEqual(
    await (await f.send("GET", url + "/revisions/2")).json(),
    articleVersion(saved),
  );
  assert.deepEqual(await (await f.send("GET", url)).json(), saved);
});

function blogClient(f) {
  return async (method, url, body, status = 200) => {
    const r = await f.send(method, url, body);
    assert.equal(r.status, status, await r.clone().text());
    if (status !== 204) return r.json();
  };
}

test("博客文件夹支持嵌套、移动和安全删除，归类不改正文版本", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const path = "/api/blog/folders";
  const send = blogClient(f);
  const parent = await send("POST", path, { name: " 笔记 " }, 201);
  const child = await send(
    "POST",
    path,
    { name: "示例", parentId: parent.id },
    201,
  );
  const url = path + "/" + parent.id;
  await send("PATCH", url, { parentId: child.id }, 400);
  await send("PATCH", url, { parentId: parent.id }, 400);
  await send("POST", path, { name: " " }, 400);
  assert.equal((await send("PATCH", url, { name: "学习" })).name, "学习");
  const sub = path + "/" + child.id;
  assert.equal((await send("PATCH", sub, { parentId: null })).parentId, null);
  await send("PATCH", sub, { parentId: parent.id });
  const post = await send(
    "POST",
    "/api/blog",
    { title: "分类测试", content: "abc", folderId: child.id },
    201,
  );
  const article = "/api/blog/" + post.id;
  const read = async () =>
    (await send("GET", "/api/blog?q=abc")).find((p) => p.id === post.id)
      .folderId;
  assert.equal(await read(), child.id);
  await send("PATCH", article, { folderId: 9999 }, 404);
  await send("PATCH", article, { folderId: null }, 204);
  assert.equal(await read(), null);
  await send("PATCH", article, { folderId: parent.id }, 204);
  assert.equal(await read(), parent.id);
  await send("DELETE", url, undefined, 204);
  assert.equal(await read(), null);
  assert.deepEqual(await send("GET", path), [{ ...child, parentId: null }]);
  assert.deepEqual(await send("GET", article), post);
});

test("升级保留原文件夹与历史，文章可跨层移动，不能形成环", async (t) => {
  const f = await fixture(t, {}, 66);
  await f.setup();
  const send = blogClient(f);
  const path = "/api/blog";
  const folder = await send("POST", path + "/folders", { name: "主题" }, 201);
  const root = path + "/1";
  await f.db
    .prepare("UPDATE blog_posts SET folder_id=? WHERE id=1")
    .bind(folder.id)
    .run();
  const original = await send("GET", root + "/revisions/1");
  await f.migrateTo();
  assert.deepEqual(await send("GET", root), { ...original, tagIds: [] });
  const edited = await send("PUT", root, {
    title: "主题文章",
    content: "正文",
    version: 1,
  });
  const summary = async (id) =>
    (await send("GET", path)).find((p) => p.id === id);
  assert.equal((await summary(1)).folderId, folder.id);
  assert.equal((await summary(1)).parentId, null);
  assert.equal((await summary(1)).version, 2);
  assert.deepEqual(await send("GET", root + "/revisions/1"), original);
  const draft = { title: "子文章", content: "nested-search" };
  for (const [data, status] of [
    [{ parentId: 1, folderId: folder.id }, 400],
    [{ parentId: "1" }, 400],
    [{ parentId: 0 }, 400],
    [{ parentId: 9999 }, 404],
  ]) {
    await send("POST", path, { ...draft, ...data }, status);
    await send("PATCH", root, data, status);
  }
  const child = await send("POST", path, { ...draft, parentId: 1 }, 201);
  const leaf = await send(
    "POST",
    path,
    { ...draft, title: "孙文章", parentId: child.id },
    201,
  );
  const results = await send("GET", path + "?q=nested-search");
  assert.deepEqual(
    results.map((p) => [p.id, p.parentId, p.folderId]),
    [
      [leaf.id, child.id, null],
      [child.id, 1, null],
    ],
  );
  for (const parentId of [1, child.id, leaf.id])
    await send("PATCH", root, { parentId }, 400);
  await send("PATCH", root, {}, 400);
  await send("PATCH", path + "/9999", { parentId: 1 }, 404);
  await send("PATCH", root, { parentId: 2 }, 204);
  assert.equal((await summary(1)).folderId, null);
  assert.equal((await summary(1)).parentId, 2);
  assert.equal((await summary(child.id)).parentId, 1);
  await send("PATCH", root, { folderId: folder.id }, 204);
  assert.equal((await summary(1)).parentId, null);
  assert.equal((await summary(1)).folderId, folder.id);
  await send("DELETE", path + "/folders/" + folder.id, undefined, 204);
  assert.equal((await summary(1)).folderId, null);
  assert.equal((await summary(child.id)).parentId, 1);
  await send("PATCH", path + "/" + child.id, { folderId: null }, 204);
  assert.equal((await summary(child.id)).parentId, null);
  assert.equal((await summary(leaf.id)).parentId, child.id);
  assert.deepEqual(await send("GET", root), edited);
  assert.deepEqual(await send("GET", root + "/revisions/1"), original);
  assert.deepEqual(await send("GET", path + "/" + child.id), child);
});

test("删除只覆盖已确认的整棵文章树和历史，遗漏、移入移出或版本变化时拒绝", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const send = blogClient(f);
  const path = "/api/blog";
  const root = path + "/1";
  const add = (parentId, title) =>
    send("POST", path, { parentId, title, content: "内容" }, 201);
  const child = await add(1, "子文章");
  const leaf = await add(child.id, "孙文章");
  const sibling = await add(1, "同级文章");
  const before = [
    [child.id, 1],
    [leaf.id, 1],
    [sibling.id, 1],
  ];
  await send("DELETE", root, { version: 1 }, 409);
  await send("DELETE", root, { version: 1, descendants: before.slice(1) }, 409);
  await send("DELETE", root, { version: 1, descendants: [child.id] }, 400);
  await send("PATCH", path + "/" + sibling.id, { parentId: 2 }, 204);
  const replacement = await add(1, "新子文章");
  await send("DELETE", root, { version: 1, descendants: before }, 409);
  await send("PUT", path + "/" + leaf.id, {
    title: "更新的孙文章",
    content: "更新",
    version: 1,
  });
  const descendants = [
    [replacement.id, 1],
    [leaf.id, 2],
    [child.id, 1],
  ];
  await send(
    "DELETE",
    root,
    {
      version: 1,
      descendants: [
        [replacement.id, 1],
        [leaf.id, 1],
        [child.id, 1],
      ],
    },
    409,
  );
  await send("DELETE", root, { version: 2, descendants }, 409);
  assert.equal(
    (await send("GET", path + "/" + leaf.id + "/revisions")).length,
    2,
  );
  await send("DELETE", root, { version: 1, descendants }, 204);
  for (const id of [1, child.id, leaf.id, replacement.id]) {
    await send("GET", path + "/" + id, undefined, 404);
    await send("GET", path + "/" + id + "/revisions", undefined, 404);
  }
  assert.deepEqual(await send("GET", path + "/" + sibling.id), sibling);
  assert.deepEqual(
    await send("GET", path + "/" + sibling.id + "/revisions/1"),
    articleVersion(sibling),
  );
  assert.deepEqual((await send("GET", path)).map((p) => p.id).sort(), [
    2,
    3,
    sibling.id,
  ]);
});

test("博客和计划分别校验标签，列表和编辑页共用关联，标签独立于正文历史", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const send = blogClient(f);
  const tag = (scope, name) =>
    send("POST", "/api/tags", { scope, name, color: "#123abc" }, 201);
  const plan = await tag("plan", "学习");
  const first = await tag("blog", "学习");
  const other = await tag("blog", "读书");
  assert.deepEqual(await send("GET", "/api/blog/tags"), [first, other]);
  const draft = { title: "读书笔记", content: "书中的例子" };
  const task = { bucket: "today", date: "2026-10-13", title: "今日阅读" };
  await send("POST", "/api/tasks", { ...task, tagIds: [first.id] }, 400);
  const createdTask = await send(
    "POST",
    "/api/tasks",
    { ...task, tagIds: [plan.id] },
    201,
  );
  await send(
    "PATCH",
    "/api/tasks/" + createdTask.id,
    { version: 1, tagIds: [first.id] },
    400,
  );
  for (const tagIds of [
    null,
    "x",
    [1],
    ["missing"],
    [plan.id],
    [plan.id, first.id],
  ])
    await send("POST", "/api/blog", { ...draft, tagIds }, 400);
  const article = await send(
    "POST",
    "/api/blog",
    {
      ...draft,
      parentId: 1,
      tagIds: [first.id, other.id, first.id],
    },
    201,
  );
  const path = "/api/blog/" + article.id;
  const search = "/api/blog?q=" + encodeURIComponent("书中的例子");
  const load = () => send("GET", path);
  const changes = () => send("GET", path + "/revisions");
  const relations = () => send("GET", "/api/board?tagRelations=1");
  const original = await changes();
  assert.deepEqual(article.tagIds, [first.id, other.id]);
  assert.deepEqual(await load(), article);
  assert.deepEqual((await send("GET", search))[0].tagIds, article.tagIds);
  assert.equal((await f.board()).blogTagRelations, undefined);
  assert.deepEqual((await relations()).blogTagRelations, [
    {
      id: article.id,
      title: article.title,
      updatedAt: article.updatedAt,
      tagIds: article.tagIds,
    },
  ]);
  await send(
    "PATCH",
    "/api/tags/" + first.id,
    { scope: "plan", name: "改分类" },
    409,
  );
  await send("PATCH", "/api/tags/" + first.id, {
    name: "阅读笔记",
    color: "#12FBC1",
  });
  assert.equal(
    (await f.board()).tags.find((t) => t.id === first.id).color,
    "#12fbc1",
  );
  assert.deepEqual(await load(), article);
  await send("PUT", path, { ...draft, version: 1, tagIds: [plan.id] }, 400);
  await send("PUT", path, { ...draft, version: 1, tagIds: [other.id] });
  assert.deepEqual(await load(), { ...article, tagIds: [other.id] });
  await send("PATCH", path, { folderId: null }, 204);
  assert.deepEqual((await load()).tagIds, [other.id]);
  await f.now("2026-10-13T01:01:00Z");
  const cleared = await send("PUT", path, { ...draft, version: 1, tagIds: [] });
  assert.deepEqual(cleared, { ...article, tagIds: [] });
  assert.deepEqual(await changes(), original);
  assert.deepEqual((await relations()).blogTagRelations, []);
  const edited = await send("PUT", path, {
    ...draft,
    version: 1,
    content: "新正文",
    tagIds: [first.id, other.id],
  });
  assert.equal(edited.version, 2);
  assert.deepEqual(edited.tagIds, article.tagIds);
  await send("PUT", path, { ...draft, version: 1, tagIds: [] }, 409);
  const restored = await send("PUT", path, { ...draft, version: 2 });
  assert.deepEqual(restored.tagIds, article.tagIds);
  assert.equal(restored.version, 3);
  assert.deepEqual(
    await send("GET", path + "/revisions/1"),
    articleVersion(article),
  );
  const beforeDelete = await changes();
  await send("DELETE", "/api/tags", { ids: [plan.id, first.id] }, 204);
  assert.deepEqual(await load(), { ...restored, tagIds: [other.id] });
  assert.deepEqual(await changes(), beforeDelete);
  assert.deepEqual((await f.board()).buckets.today[0].tagIds, []);
  assert.deepEqual((await relations()).blogTagRelations[0].tagIds, [other.id]);
  await send("DELETE", "/api/tags/" + other.id, undefined, 204);
  assert.deepEqual(await load(), { ...restored, tagIds: [] });
  assert.deepEqual((await relations()).blogTagRelations, []);
  await send("DELETE", path, { version: restored.version }, 204);
});
