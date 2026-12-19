import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";

test("reusable plan tags persist across task changes and can be recolored", async (t) => {
  const f = await fixture(t);
  const date = "2026-10-13";
  assert.equal((await f.send("POST", "/api/tags", {})).status, 401);
  await f.setup();
  const existing = await f.create("today", date, "原有计划");
  assert.deepEqual(existing.tagIds, []);
  assert.deepEqual((await f.board()).tags, []);

  assert.equal(
    (
      await f.send("POST", "/api/tags", {
        scope: "plan",
        name: "工作",
        color: "purple",
      })
    ).status,
    400,
  );
  const response = await f.send("POST", "/api/tags", {
    scope: "plan",
    name: " 工作 ",
    color: "#8B5CF6",
    description: " 项目进度\n团队协作 ",
  });
  assert.equal(response.status, 201, await response.clone().text());
  const tag = await response.json();
  assert.deepEqual(tag, {
    id: tag.id,
    scope: "plan",
    name: "工作",
    color: "#8b5cf6",
    description: "项目进度\n团队协作",
    createdAt: "2026-10-13T01:00:00.000Z",
  });
  assert.equal(
    (
      await f.send("POST", "/api/tags", {
        scope: "plan",
        name: "工作",
        color: "#06b6d4",
      })
    ).status,
    409,
  );
  const tagIds = [tag.id];
  const payload = { bucket: "today", date, title: "新计划" };
  assert.equal(
    (await f.send("POST", "/api/tasks", { ...payload, tagIds: ["missing"] }))
      .status,
    400,
  );
  const created = await f.send("POST", "/api/tasks", {
    ...payload,
    tagIds: [tag.id, tag.id],
  });
  assert.equal(created.status, 201, await created.clone().text());
  const task = await created.json();
  assert.deepEqual(task.tagIds, tagIds);

  const assigned = await f.send("PATCH", "/api/tasks/" + existing.id, {
    version: existing.version,
    tagIds,
  });
  assert.equal(assigned.status, 200, await assigned.clone().text());
  const updated = await assigned.json();
  const recolored = await f.send("PATCH", "/api/tags/" + tag.id, {
    color: "#123456",
  });
  assert.equal(recolored.status, 200, await recolored.clone().text());
  const board = await f.board();
  assert.deepEqual(board.tags, [{ ...tag, color: "#123456" }]);
  assert.deepEqual(
    board.buckets.today.map((item) => item.tagIds),
    [tagIds, tagIds],
  );

  const completed = await f.send("PATCH", "/api/tasks/" + task.id, {
    version: task.version,
    done: true,
  });
  assert.equal(completed.status, 200, await completed.clone().text());
  assert.deepEqual((await completed.json()).tagIds, tagIds);
  const untagged = await f.send("PATCH", "/api/tasks/" + updated.id, {
    version: updated.version,
    tagIds: [],
  });
  assert.equal(untagged.status, 200, await untagged.clone().text());
  const exported = await (await f.send("GET", "/api/export")).json();
  assert.deepEqual(exported.taskTags, board.tags);
  assert.deepEqual(
    exported.tasks.find((item) => item.id === updated.id).tagIds,
    [],
  );
  assert.deepEqual(
    exported.tasks.find((item) => item.id === task.id).tagIds,
    tagIds,
  );
});

test("tag management renames a shared label and removes only that label from active and trashed plans", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const first = await (
    await f.send("POST", "/api/tags", {
      scope: "plan",
      name: "工作",
      color: "#8b5cf6",
    })
  ).json();
  const kept = await (
    await f.send("POST", "/api/tags", {
      scope: "plan",
      name: "家庭",
      color: "#10b981",
    })
  ).json();
  const route = `/api/tags/${first.id}`;
  assert.equal(first.description, "");
  assert.equal((await f.send("PATCH", route, { name: kept.name })).status, 409);
  const renamed = await f.send("PATCH", route, {
    name: " 项目 ",
    color: "#06b6d4",
  });
  assert.equal(renamed.status, 200, await renamed.clone().text());
  assert.deepEqual(await renamed.json(), {
    ...first,
    name: "项目",
    color: "#06b6d4",
  });

  const payload = { date: "2026-10-13", bucket: "today" };
  const activeResponse = await f.send("POST", "/api/tasks", {
    ...payload,
    title: "计划一",
    tagIds: [first.id, kept.id],
  });
  assert.equal(activeResponse.status, 201, await activeResponse.clone().text());
  const active = await activeResponse.json();
  const trashedResponse = await f.send("POST", "/api/tasks", {
    ...payload,
    title: "计划二",
    tagIds: [first.id],
  });
  assert.equal(
    trashedResponse.status,
    201,
    await trashedResponse.clone().text(),
  );
  const trashed = await trashedResponse.json();
  assert.equal(
    (
      await f.send("DELETE", `/api/tasks/${trashed.id}`, {
        version: trashed.version,
      })
    ).status,
    204,
  );
  assert.deepEqual((await f.board()).buckets.today[0].tagIds, [
    first.id,
    kept.id,
  ]);

  assert.equal((await f.send("DELETE", route)).status, 204);
  const board = await f.board();
  assert.deepEqual(board.tags, [kept]);
  assert.deepEqual(
    board.buckets.today.map(({ id, tagIds }) => ({ id, tagIds })),
    [{ id: active.id, tagIds: [kept.id] }],
  );
  assert.deepEqual(
    board.trash.map(({ id, tagIds }) => ({ id, tagIds })),
    [{ id: trashed.id, tagIds: [] }],
  );
  assert.equal(
    (
      await f.send("PATCH", `/api/tasks/${active.id}`, {
        version: active.version,
        tagIds: active.tagIds,
      })
    ).status,
    409,
  );
  assert.equal((await f.send("DELETE", route)).status, 404);
});

test("tags without a recorded creation time can save and clear their description", async (t) => {
  const f = await fixture(t, {}, 67);
  await f.setup();
  const id = "111111111111111111111111";
  await f.db
    .prepare("INSERT INTO task_tags(id,user_id,name,color) VALUES(?,1,?,?)")
    .bind(id, "旧标签", "#8b5cf6")
    .run();
  await f.migrateTo();
  const tag = {
    id,
    scope: "plan",
    name: "旧标签",
    color: "#8b5cf6",
    description: "",
    createdAt: null,
  };
  assert.deepEqual((await f.board()).tags, [tag]);

  const route = `/api/tags/${id}`;
  assert.equal(
    (await f.send("PATCH", route, { description: null })).status,
    400,
  );
  const updated = await f.send("PATCH", route, { description: " 标签用途 " });
  assert.equal(updated.status, 200, await updated.clone().text());
  assert.deepEqual(await updated.json(), { ...tag, description: "标签用途" });
  assert.deepEqual((await f.board()).tags, [
    { ...tag, description: "标签用途" },
  ]);

  const cleared = await f.send("PATCH", route, { description: "" });
  assert.equal(cleared.status, 200, await cleared.clone().text());
  assert.deepEqual((await f.board()).tags, [tag]);
});

test("标签管理可以一次删除全选的大批量标签", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const ids = Array.from({ length: 625 }, (_, i) =>
    i.toString(16).padStart(24, "0"),
  );
  await f.db
    .prepare(
      `INSERT INTO tags(id, user_id, scope, name, color)
       SELECT value, 1, 'plan', value, '#123abc' FROM json_each(?)`,
    )
    .bind(JSON.stringify(ids))
    .run();
  const keep = ids.pop();
  const response = await f.send("DELETE", "/api/tags", { ids });
  assert.equal(response.status, 204, await response.text());
  assert.deepEqual(
    (await f.board()).tags.map((tag) => tag.id),
    [keep],
  );
});

test("tag management reads all linked plans and removes selected tags in one update per plan", async (t) => {
  const f = await fixture(t);
  const path = "/api/tags";
  assert.equal((await f.send("DELETE", path, { ids: [] })).status, 401);
  await f.setup();

  async function createTag(name) {
    const response = await f.send("POST", path, {
      scope: "plan",
      name,
      color: "#8b5cf6",
    });
    assert.equal(response.status, 201);
    return (await response.json()).id;
  }

  async function createPlan(title, date, tagIds) {
    const response = await f.send("POST", "/api/tasks", {
      title,
      date,
      tagIds,
      bucket: "today",
    });
    assert.equal(response.status, 201);
    return response.json();
  }

  const first = await createTag("工作");
  const second = await createTag("项目");
  const kept = await createTag("生活");
  const date = "2026-10-13";
  const active = await createPlan("当前计划", date, [first, second, kept]);
  const future = await createPlan("未来计划", "2026-11-12", [second]);
  const completed = await createPlan("已完成计划", date, [kept]);
  const trashed = await createPlan("回收站计划", date, [first, second]);
  assert.equal(
    (
      await f.send("PATCH", `/api/tasks/${completed.id}`, {
        version: completed.version,
        done: true,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await f.send("DELETE", `/api/tasks/${trashed.id}`, {
        version: trashed.version,
      })
    ).status,
    204,
  );

  assert.equal((await f.board()).taskTagRelations, undefined);
  const withRelations = "/api/board?tagRelations=1";
  const before = await (await f.send("GET", withRelations)).json();
  assert.deepEqual(
    new Set(before.taskTagRelations.map(({ id, status }) => `${id}:${status}`)),
    new Set([
      `${active.id}:pending`,
      `${future.id}:pending`,
      `${completed.id}:done`,
      `${trashed.id}:trash`,
    ]),
  );
  assert.equal(
    (await f.send("DELETE", path, { ids: [first, null] })).status,
    400,
  );
  assert.equal(
    (await f.send("DELETE", path, { ids: [first, second, first] })).status,
    204,
  );
  assert.equal(
    (await f.send("DELETE", path, { ids: [first, second] })).status,
    204,
  );

  const after = await (await f.send("GET", withRelations)).json();
  assert.deepEqual(
    after.tags.map(({ id }) => id),
    [kept],
  );
  const updated = after.buckets.today.find(({ id }) => id === active.id);
  assert.deepEqual(updated.tagIds, [kept]);
  assert.equal(updated.version, active.version + 1);
  const stillTrashed = after.trash.find(({ id }) => id === trashed.id);
  assert.deepEqual(stillTrashed.tagIds, []);
  assert.equal(stillTrashed.version, trashed.version + 2);
  assert.deepEqual(
    after.taskTagRelations.map(({ id }) => id).sort(),
    [active.id, completed.id].sort(),
  );
  const futureBoard = await f.board(future.date);
  assert.deepEqual(
    futureBoard.buckets.today.find(({ id }) => id === future.id).tagIds,
    [],
  );
});

test("标签按分类判重，可移动未使用的标签，升级保留旧计划与文章历史", async (t) => {
  const f = await fixture(t, {}, 67);
  await f.setup();
  const id = "0123456789abcdef01234567";
  const createdAt = "2026-10-12T23:00:00.000Z";
  const task = await f.create("today", "2026-10-13", "旧计划");
  await f.db.batch([
    f.db
      .prepare(
        "INSERT INTO task_tags(id,user_id,name,color,description,created_at) VALUES(?,1,'Ideas','#8b5cf6','旧描述',?)",
      )
      .bind(id, createdAt),
    f.db
      .prepare("UPDATE tasks SET tag_ids=? WHERE id=?")
      .bind(JSON.stringify([id]), task.id),
    f.db.prepare("UPDATE blog_posts SET parent_id=2 WHERE id=1"),
  ]);
  const history = () =>
    f.db
      .prepare("SELECT * FROM blog_post_revisions ORDER BY post_id, version")
      .all()
      .then((r) => r.results);
  const before = await history();
  await f.migrateTo();
  const board = await f.board();
  assert.deepEqual(board.tags, [
    {
      id,
      scope: "plan",
      name: "Ideas",
      color: "#8b5cf6",
      description: "旧描述",
      createdAt,
    },
  ]);
  assert.deepEqual(board.buckets.today[0].tagIds, [id]);
  assert.equal(board.buckets.today[0].version, task.version);
  assert.deepEqual(await history(), before);
  assert.deepEqual(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results,
    [],
  );
  const posts = await (await f.send("GET", "/api/blog")).json();
  assert.equal(posts.find((p) => p.id === 1).parentId, 2);
  for (const post of posts) assert.deepEqual(post.tagIds, []);
  const path = "/api/tags";
  const data = { name: "ideas", color: "#123abc" };
  for (const scope of [undefined, "other", null]) {
    assert.equal((await f.send("POST", path, { ...data, scope })).status, 400);
  }
  assert.equal(
    (await f.send("PATCH", path + "/" + id, { scope: "other" })).status,
    400,
  );
  assert.equal(
    (await f.send("POST", path, { ...data, scope: "plan" })).status,
    409,
  );
  assert.equal(
    (await f.send("PATCH", path + "/" + id, { scope: "blog" })).status,
    409,
  );
  const created = await f.send("POST", path, { ...data, scope: "blog" });
  assert.equal(created.status, 201, await created.clone().text());
  const tag = await created.json();
  assert.equal(tag.scope, "blog");
  assert.notEqual(tag.id, id);
  assert.equal(
    (await f.send("POST", path, { ...data, scope: "blog" })).status,
    409,
  );
  const route = path + "/" + tag.id;
  assert.equal((await f.send("PATCH", route, { scope: "plan" })).status, 409);
  const moved = await f.send("PATCH", route, { scope: "plan", name: "收集" });
  assert.equal(moved.status, 200, await moved.clone().text());
  assert.deepEqual(await moved.json(), { ...tag, scope: "plan", name: "收集" });
  assert.equal((await f.send("PATCH", route, { scope: "blog" })).status, 200);
  const exported = await (await f.send("GET", "/api/export")).json();
  assert.deepEqual(exported.taskTags, board.tags);
});
