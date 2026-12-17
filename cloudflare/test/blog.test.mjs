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
