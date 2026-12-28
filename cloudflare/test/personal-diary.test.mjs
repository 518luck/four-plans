import assert from "node:assert/strict";
import { test } from "vitest";
import { fixture } from "./fixture.mjs";

const diary = "/api/diary";
const gallery = diary + "/entries";
const mascotDiary = "/api/assistant/diary";
const today = "2026-10-13";
const entryPath = (note) => diary + "/" + note.id;
const newRequestId = () => crypto.randomUUID().replaceAll("-", "");

async function json(f, method, path, data, status = 200) {
  const response = await f.send(method, path, data);
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

function create(f, date, content) {
  return json(
    f,
    "POST",
    diary,
    { date, content, requestId: newRequestId() },
    201,
  );
}

test("personal diary saves and edits multiple entries on the same date independently", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("GET", gallery)).status, 401);
  assert.equal((await f.send("GET", diary + "/dates")).status, 401);
  assert.equal((await f.send("GET", diary + "/1")).status, 401);
  assert.equal(
    (await f.send("POST", diary, { date: today, content: "日记" })).status,
    401,
  );
  assert.equal(
    (await f.send("PUT", diary + "/1", { date: today, content: "日记" }))
      .status,
    401,
  );
  await f.setup();

  await json(f, "PUT", mascotDiary, { content: "玩偶日记", version: 0 });
  assert.deepEqual(await json(f, "GET", gallery), {
    cards: [],
    nextBefore: null,
  });

  const markdown =
    "# 第一篇日记\n\n- [测试链接][ref]\n\n[ref]: https://example.com/\n\n";
  const first = await create(f, today, markdown);
  const second = await create(f, today, "第二篇日记");
  assert.equal(first.date, today);
  assert.equal(first.content, markdown);
  assert.ok(Number.isSafeInteger(first.id));
  assert.match(first.version, /^[0-9a-f]{32}$/);
  assert.notEqual(first.id, second.id);

  const updated = await json(f, "PUT", entryPath(first), {
    date: today,
    content: "第一篇日记已修改",
    version: first.version,
  });
  assert.equal(updated.id, first.id);
  assert.notEqual(updated.version, first.version);
  assert.deepEqual(await json(f, "GET", entryPath(first)), { note: updated });
  assert.deepEqual(await json(f, "GET", entryPath(second)), { note: second });
  assert.deepEqual(await json(f, "GET", gallery + "?month=2026-10"), {
    cards: [
      { id: second.id, date: today, preview: second.content },
      { id: first.id, date: today, preview: updated.content },
    ],
    nextBefore: null,
  });
  assert.equal((await json(f, "GET", mascotDiary)).note.content, "玩偶日记");
});

test("calendar searches the full text of one day's personal entries before pagination", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const path = gallery + "?date=" + today;
  const query = path + "&q=" + encodeURIComponent("杭州 50%_abc");
  await create(f, "2026-10-12", "杭州 50%_abc");
  const match = await create(f, today, "云".repeat(400) + "杭州 50%_ABC");
  await create(f, today, "杭州 500 abc");
  await f.db.batch(
    Array.from({ length: 30 }, () =>
      f.db
        .prepare(
          "INSERT INTO personal_diary_entries(date, content) VALUES (?, '散步')",
        )
        .bind(today),
    ),
  );
  const page = await json(f, "GET", path);
  assert.equal(page.cards.length, 30);
  const more = await json(f, "GET", path + "&before=" + page.nextBefore);
  assert.equal(more.cards.length, 2);
  assert.equal(more.nextBefore, null);
  const found = await json(f, "GET", query);
  assert.deepEqual(
    found.cards.map((card) => card.id),
    [match.id],
  );
  assert.equal(found.nextBefore, null);
  await json(f, "PUT", entryPath(match), {
    date: "2026-10-12",
    content: match.content,
    version: match.version,
  });
  assert.deepEqual((await json(f, "GET", query)).cards, []);
  for (const params of [
    "date=2026-02-29",
    "date=2026-10-14",
    "date=" + today + "&month=2026-10",
  ]) {
    await json(f, "GET", gallery + "?" + params, undefined, 400);
  }
});

test("retrying the same diary creation returns the original entry without overwriting edits", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const draft = {
    date: today,
    content: "同一份草稿",
    requestId: newRequestId(),
  };
  const [saved, retried] = await Promise.all([
    json(f, "POST", diary, draft, 201),
    json(f, "POST", diary, draft, 201),
  ]);
  assert.deepEqual(retried, saved);

  const separate = await create(f, draft.date, draft.content);
  assert.notEqual(separate.id, saved.id);
  const updated = await json(f, "PUT", entryPath(saved), {
    date: draft.date,
    content: "已编辑",
    version: saved.version,
  });
  assert.deepEqual(await json(f, "POST", diary, draft, 201), updated);
  const { cards } = await json(f, "GET", gallery);
  assert.deepEqual(
    cards.map(({ id }) => id),
    [separate.id, saved.id],
  );
  await json(f, "POST", diary, { ...draft, requestId: "invalid" }, 400);
});

test("personal diary pages across same-date entries and applies the month filter", async (t) => {
  const f = await fixture(t);
  await f.setup();

  const dates = [
    "2026-09-30",
    "2026-10-12",
    ...Array.from({ length: 33 }, () => today),
  ];
  await f.db.batch(
    dates.map((date, index) =>
      f.db
        .prepare(
          "INSERT INTO personal_diary_entries(id, date, content) VALUES (?, ?, ?)",
        )
        .bind(index + 1, date, `# 第 ${index + 1} 篇\n\n今天的记录`),
    ),
  );
  assert.deepEqual(await json(f, "GET", diary + "/dates"), [
    { date: today, count: 33 },
    { date: "2026-10-12", count: 1 },
    { date: "2026-09-30", count: 1 },
  ]);
  const newestIds = dates.map((_, index) => index + 1).reverse();
  const first = await json(f, "GET", gallery);
  assert.deepEqual(
    first.cards.map(({ id }) => id),
    newestIds.slice(0, 30),
  );
  assert.equal(first.cards[0].preview, "# 第 35 篇\n\n今天的记录");
  assert.equal(first.cards.at(-1).date, today);
  assert.equal(first.nextBefore, today + ":6");
  const second = await json(f, "GET", gallery + "?before=" + first.nextBefore);
  assert.deepEqual(
    second.cards.map(({ id }) => id),
    newestIds.slice(30),
  );
  assert.equal(second.nextBefore, null);

  const filtered = await json(f, "GET", gallery + "?month=2026-10");
  assert.deepEqual(filtered, first);
  const remaining = await json(
    f,
    "GET",
    gallery + "?month=2026-10&before=" + filtered.nextBefore,
  );
  assert.deepEqual(
    remaining.cards.map(({ id }) => id),
    [5, 4, 3, 2],
  );
  assert.equal(remaining.nextBefore, null);
  const september = await json(f, "GET", gallery + "?month=2026-09");
  assert.deepEqual(
    september.cards.map(({ id }) => id),
    [1],
  );
  await json(f, "GET", gallery + "?before=2026-10-13", undefined, 400);
});

test("changing a diary date keeps its identity even when that date already has an entry", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const target = "2026-09-30";
  const original = await create(f, today, "原来的日记");
  const existing = await create(f, target, "目标日期已有的日记");
  const edit = { content: "修改后的日记", version: original.version };
  await json(
    f,
    "PUT",
    entryPath(original),
    { ...edit, date: "2026-10-14" },
    400,
  );
  const moved = await json(f, "PUT", entryPath(original), {
    ...edit,
    date: target,
  });
  assert.equal(moved.id, original.id);
  assert.equal(moved.date, target);
  assert.equal(moved.content, edit.content);
  assert.notEqual(moved.version, original.version);
  assert.deepEqual(await json(f, "GET", entryPath(existing)), {
    note: existing,
  });

  const after = await create(f, today, "原日期的新日记");
  const stale = await json(
    f,
    "PUT",
    entryPath(original),
    { ...edit, date: today },
    409,
  );
  assert.equal(stale.code, "note_changed");
  assert.deepEqual(await json(f, "GET", entryPath(original)), { note: moved });
  assert.deepEqual(await json(f, "GET", entryPath(after)), { note: after });
  const september = await json(f, "GET", gallery + "?month=2026-09");
  assert.deepEqual(
    september.cards.map(({ id }) => id),
    [existing.id, original.id],
  );
});

test("blank drafts create no diary and cleared entries stay out of the gallery", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const blank = " \r\n\t\u3000\u00A0 ";
  await json(
    f,
    "POST",
    diary,
    { date: today, content: blank, requestId: newRequestId() },
    400,
  );
  await json(
    f,
    "POST",
    diary,
    { date: "2026-10-14", content: "未来日记", requestId: newRequestId() },
    400,
  );
  assert.deepEqual(await json(f, "GET", gallery), {
    cards: [],
    nextBefore: null,
  });

  const original = await create(f, today, "稍后清空");
  const kept = await create(f, today, "保留的日记");
  await json(f, "PUT", entryPath(original), {
    content: blank,
    date: today,
    version: original.version,
  });
  assert.deepEqual(await json(f, "GET", diary + "/dates"), [
    { date: today, count: 1 },
  ]);
  const visible = await json(f, "GET", gallery);
  assert.deepEqual(
    visible.cards.map(({ id }) => id),
    [kept.id],
  );
  await json(f, "GET", diary + "/9999", undefined, 404);
});
