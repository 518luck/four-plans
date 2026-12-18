import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { applyMigration, fixture } from "./fixture.mjs";

test("博客只对登录账号开放，升级后原有日记保持独立", async (t) => {
  const f = await fixture(t, {}, 63);
  await f.setup();
  const diary = await f.send("POST", "/api/diary", {
    date: "2026-10-12",
    content: "独立日记",
    requestId: crypto.randomUUID().replaceAll("-", ""),
  });
  assert.equal(diary.status, 201, await diary.clone().text());
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0064_blog_posts.sql", import.meta.url),
      "utf8",
    ),
  );
  for (const file of ["0065_blog_post_revisions", "0066_blog_folders"])
    await applyMigration(
      f.db,
      await readFile(
        new URL("../migrations/" + file + ".sql", import.meta.url),
        "utf8",
      ),
    );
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
  const original = await (await f.send("GET", url)).json();
  await applyMigration(
    f.db,
    await readFile(
      new URL("../migrations/0065_blog_post_revisions.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(await (await f.send("GET", url)).json(), original);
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
    saved,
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
      versions[version - 1],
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
  assert.deepEqual(await (await f.send("GET", history + "/52")).json(), latest);
  assert.deepEqual(
    await (await f.send("GET", history + "/53")).json(),
    restored,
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
    saved,
  );
  assert.deepEqual(await (await f.send("GET", url)).json(), saved);
});

async function blogClient(t) {
  const f = await fixture(t);
  await f.setup();
  return async (method, url, body, status = 200) => {
    const r = await f.send(method, url, body);
    assert.equal(r.status, status, await r.clone().text());
    if (status !== 204) return r.json();
  };
}

test("博客文件夹支持嵌套、移动和安全删除，归类不改正文版本", async (t) => {
  const send = await blogClient(t);
  const path = "/api/blog/folders";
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

test("目录被另一个窗口删除后，拒绝过期写入，允许原稿改存顶层", async (t) => {
  const send = await blogClient(t);
  const path = "/api/blog/folders";
  const removed = await send("POST", path, { name: "旧目录" }, 201);
  const target = await send("POST", path, { name: "保留" }, 201);
  const draft = { title: "新文章", content: "待保存的草稿" };
  const post = await send(
    "POST",
    "/api/blog",
    { title: "已有文章", content: "原文", folderId: target.id },
    201,
  );
  const url = path + "/" + removed.id;
  const article = "/api/blog/" + post.id;
  await send("DELETE", url, undefined, 204);
  await send("PATCH", url, { parentId: null }, 404);
  await send("PATCH", url, { parentId: target.id }, 404);
  await send("PATCH", path + "/" + target.id, { parentId: removed.id }, 404);
  await send("POST", path, { name: "子目录", parentId: removed.id }, 404);
  await send("PATCH", article, { folderId: removed.id }, 404);
  await send("PATCH", "/api/blog/9999", { folderId: target.id }, 404);
  const rejected = await send(
    "POST",
    "/api/blog",
    { ...draft, folderId: removed.id },
    404,
  );
  assert.equal(rejected.code, "folder_not_found");
  assert.deepEqual(await send("GET", "/api/blog?q=待保存的草稿"), []);
  assert.equal(
    (await send("GET", "/api/blog?q=已有文章"))[0].folderId,
    target.id,
  );
  assert.deepEqual(await send("GET", path), [target]);
  const retry = await send(
    "POST",
    "/api/blog",
    { ...draft, folderId: null },
    201,
  );
  assert.deepEqual(
    await send("GET", "/api/blog/" + retry.id + "/revisions/1"),
    retry,
  );
});

test("博客文件夹同时改名和移动时，两个字段一起校验、一起保存", async (t) => {
  const send = await blogClient(t);
  const path = "/api/blog/folders";
  const parent = await send("POST", path, { name: "一" }, 201);
  const folder = await send("POST", path, { name: "二" }, 201);
  const url = path + "/" + folder.id;
  const read = async () =>
    (await send("GET", path)).find((row) => row.id === folder.id);
  for (const [name, parentId, status] of [
    [" ", parent.id, 400],
    ["长".repeat(61), parent.id, 400],
    ["新名称", folder.id, 400],
    ["新名称", 9999, 404],
  ]) {
    await send("PATCH", url, { name, parentId }, status);
    assert.deepEqual(await read(), folder);
  }
  const moved = { ...folder, name: "新名称", parentId: parent.id };
  assert.deepEqual(
    await send("PATCH", url, { name: " 新名称 ", parentId: parent.id }),
    moved,
  );
  assert.deepEqual(await read(), moved);
  await send("PATCH", url, { name: "单独改名" });
  assert.deepEqual(await read(), { ...moved, name: "单独改名" });
  const child = await send(
    "POST",
    path,
    { name: "三", parentId: folder.id },
    201,
  );
  await send(
    "PATCH",
    path + "/" + parent.id,
    { name: "不能改", parentId: child.id },
    400,
  );
  assert.deepEqual(
    (await send("GET", path)).find((row) => row.id === parent.id),
    parent,
  );
});
