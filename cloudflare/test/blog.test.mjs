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

test("标题和正文拒绝残缺的代理对，失败不新增文章或历史版本", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const path = "/api/blog";
  const draft = { title: "🌱", content: "第一行🌻第二行" };
  const saved = await (await f.send("POST", path, draft)).json();
  const url = path + "/" + saved.id;
  const before = await (await f.send("GET", path)).json();
  for (const field of [
    { title: "新\udc00" },
    { content: "第一行\ud83d第二行" },
  ]) {
    const invalid = { ...draft, ...field };
    assert.equal((await f.send("POST", path, invalid)).status, 400);
    assert.equal(
      (await f.send("PUT", url, { ...invalid, version: 1 })).status,
      400,
    );
  }
  assert.deepEqual(await (await f.send("GET", path)).json(), before);
  const next = { ...draft, content: "第一行正确第二行", version: 1 };
  const updated = await (await f.send("PUT", url, next)).json();
  assert.equal(updated.version, 2);
  assert.equal(updated.content, next.content);
  assert.deepEqual(
    await (await f.send("GET", url + "/revisions/2")).json(),
    updated,
  );
});

test("旧增量含残缺字符时不能用已错位的偏移量回放下一版", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const post = await (
    await f.send("POST", "/api/blog", {
      title: "标题",
      content: "甲乙",
    })
  ).json();
  const history = "/api/blog/" + post.id + "/revisions/";
  // 旧库的全文把一个孤立代理项转成三个替换字符，增量却只保留一个码元。
  for (const [version, edit] of [
    [2, [1, 0, "\ud83d"]],
    [3, [1, 3, "正确"]],
  ]) {
    await f.db
      .prepare(
        "INSERT INTO blog_post_revisions(post_id,version,updated_at,snapshot,payload) VALUES(?,?,?,0,?)",
      )
      .bind(post.id, version, post.updatedAt, JSON.stringify([[], [edit]]))
      .run();
  }
  assert.equal((await f.send("GET", history + 1)).status, 200);
  assert.equal((await f.send("GET", history + 3)).status, 500);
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
