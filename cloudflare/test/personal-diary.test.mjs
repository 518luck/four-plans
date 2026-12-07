import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.mjs";

test("personal diary saves and lists authenticated entries independently of the mascot diary", async (t) => {
  const f = await fixture(t);
  const diary = "/api/diary";
  const mascotDiary = "/api/assistant/diary";
  const day = diary + "?date=2026-10-13";
  const month = diary + "?month=2026-10";
  assert.equal((await f.send("GET", day)).status, 401);
  assert.equal(
    (await f.send("PUT", day, { content: "日记", version: null })).status,
    401,
  );
  await f.setup();

  async function json(method, path, data, status = 200) {
    const response = await f.send(method, path, data);
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }

  await json("PUT", mascotDiary, { content: "玩偶日记", version: 0 });
  assert.deepEqual(await json("GET", day), {
    note: { content: "", version: null },
  });
  assert.deepEqual(await json("GET", month), []);

  const draft = { content: "第一版日记", version: null };
  const saved = await json("PUT", day, draft);
  assert.equal(saved.content, draft.content);
  assert.match(saved.version, /^[0-9a-f]{32}$/);
  assert.equal((await json("PUT", day, draft, 409)).code, "note_changed");
  const updated = await json("PUT", day, {
    content: "修改后",
    version: saved.version,
  });
  assert.notEqual(updated.version, saved.version);
  await json("PUT", diary + "?date=2026-10-12", {
    content: "更早的记录",
    version: null,
  });
  await json("PUT", diary + "?date=2026-09-30", {
    content: "上个月的记录",
    version: null,
  });

  assert.deepEqual(await json("GET", day), {
    note: updated,
  });
  assert.deepEqual(await json("GET", month), [
    { date: "2026-10-13", preview: "修改后" },
    { date: "2026-10-12", preview: "更早的记录" },
  ]);
  assert.equal((await json("GET", mascotDiary)).note.content, "玩偶日记");
  await json("GET", diary + "?date=2026-10-14", undefined, 400);
});

test("the personal diary gallery pages across months without repeating cards", async (t) => {
  const f = await fixture(t);
  const gallery = "/api/diary/entries";
  assert.equal((await f.send("GET", gallery)).status, 401);
  await f.setup();

  const dates = Array.from({ length: 35 }, (_, index) =>
    new Date(Date.UTC(2026, 9, 13 - index)).toISOString().slice(0, 10),
  );
  await f.db.batch(
    dates.map((date) =>
      f.db
        .prepare(
          "INSERT INTO personal_diary_entries(note_key, content) VALUES(?, ?)",
        )
        .bind(date, `# ${date}\n\n今天的记录`),
    ),
  );
  await f.db
    .prepare(
      "UPDATE personal_diary_entries SET content = '   ' WHERE note_key = ?",
    )
    .bind(dates[1])
    .run();

  const visible = dates.filter((date) => date !== dates[1]);
  const first = await (await f.send("GET", gallery)).json();
  assert.deepEqual(
    first.cards.map(({ date }) => date),
    visible.slice(0, 30),
  );
  assert.equal(first.cards[0].preview, `# ${dates[0]}\n\n今天的记录`);
  assert.equal(first.nextBefore, visible[29]);
  const second = await (
    await f.send("GET", `${gallery}?before=${first.nextBefore}`)
  ).json();
  assert.deepEqual(
    second.cards.map(({ date }) => date),
    visible.slice(30),
  );
  assert.equal(second.nextBefore, null);
  assert.equal(
    (await f.send("GET", `${gallery}?before=2026-10-14`)).status,
    400,
  );
});

test("changing a personal diary date moves the current draft without overwriting another day", async (t) => {
  const f = await fixture(t);
  const diary = "/api/diary";
  const at = (date) => `${diary}?date=${date}`;
  const originalDate = "2026-10-13";
  const occupiedDate = "2026-10-12";
  const targetDate = "2026-09-30";
  assert.equal(
    (
      await f.send("PATCH", at(originalDate), {
        content: "日记",
        version: null,
        targetDate,
      })
    ).status,
    401,
  );
  await f.setup();

  async function json(method, path, data, status = 200) {
    const response = await f.send(method, path, data);
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }

  const original = await json("PUT", at(originalDate), {
    content: "原来的日记",
    version: null,
  });
  const occupied = await json("PUT", at(occupiedDate), {
    content: "目标日期已有的日记",
    version: null,
  });
  const draft = { content: "修改后的日记", version: original.version };
  assert.equal(
    (
      await json(
        "PATCH",
        at(originalDate),
        { ...draft, targetDate: occupiedDate },
        409,
      )
    ).code,
    "diary_date_taken",
  );
  assert.deepEqual(await json("GET", at(originalDate)), { note: original });
  assert.deepEqual(await json("GET", at(occupiedDate)), { note: occupied });
  await json(
    "PATCH",
    at(originalDate),
    { ...draft, targetDate: originalDate },
    400,
  );
  await json(
    "PATCH",
    at(originalDate),
    { ...draft, targetDate: "2026-10-14" },
    400,
  );

  const moved = await json("PATCH", at(originalDate), { ...draft, targetDate });
  assert.equal(moved.content, draft.content);
  assert.notEqual(moved.version, original.version);
  const empty = { note: { content: "", version: null } };
  assert.deepEqual(await json("GET", at(originalDate)), empty);
  assert.deepEqual(await json("GET", at(targetDate)), { note: moved });
  assert.deepEqual(await json("GET", diary + "?month=2026-10"), [
    { date: occupiedDate, preview: occupied.content },
  ]);
  assert.deepEqual(await json("GET", diary + "?month=2026-09"), [
    { date: targetDate, preview: moved.content },
  ]);
  assert.equal(
    (
      await json(
        "PATCH",
        at(originalDate),
        { ...draft, targetDate: "2026-10-11" },
        409,
      )
    ).code,
    "note_changed",
  );

  const newDraft = { content: "还没有保存的新日记", version: null };
  const newDate = "2026-10-10";
  assert.equal(
    (
      await json(
        "PATCH",
        at(originalDate),
        { ...newDraft, targetDate: occupiedDate },
        409,
      )
    ).code,
    "diary_date_taken",
  );
  const created = await json("PATCH", at(originalDate), {
    ...newDraft,
    targetDate: newDate,
  });
  assert.equal(created.content, newDraft.content);
  assert.match(created.version, /^[0-9a-f]{32}$/);
  assert.deepEqual(await json("GET", at(originalDate)), empty);
  assert.deepEqual(await json("GET", at(newDate)), { note: created });
});

test("a stale editor cannot overwrite or move a new diary at the original date", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const source = "/api/diary?date=2026-10-10";
  const original = await (
    await f.send("PUT", source, { content: "原日记", version: null })
  ).json();
  const move = await f.send("PATCH", source, {
    ...original,
    targetDate: "2026-10-09",
  });
  assert.equal(move.status, 200, await move.clone().text());
  const replacement = await f.send("PUT", source, {
    content: "原日期上的新日记",
    version: null,
  });
  assert.equal(replacement.status, 200, await replacement.clone().text());
  const newNote = await replacement.json();
  assert.notEqual(newNote.version, original.version);

  const staleEdit = { content: "旧窗口的草稿", version: original.version };
  const staleSave = await f.send("PUT", source, staleEdit);
  assert.equal(staleSave.status, 409);
  assert.equal((await staleSave.json()).code, "note_changed");
  const staleMove = await f.send("PATCH", source, {
    ...staleEdit,
    targetDate: "2026-10-08",
  });
  assert.equal(staleMove.status, 409);
  assert.equal((await staleMove.json()).code, "note_changed");
  assert.deepEqual(await (await f.send("GET", source)).json(), {
    note: newNote,
  });
});

test("an existing diary and an unsaved draft can move onto cleared dates", async (t) => {
  const f = await fixture(t);
  await f.setup();
  const at = (date) => `/api/diary?date=${date}`;

  for (const { source, target, saved } of [
    { source: "2026-10-12", target: "2026-10-11", saved: true },
    { source: "2026-10-10", target: "2026-10-09", saved: false },
  ]) {
    const earlier = await (
      await f.send("PUT", at(target), { content: "稍后清空", version: null })
    ).json();
    const clear = await f.send("PUT", at(target), {
      content: " \r\n\t ",
      version: earlier.version,
    });
    assert.equal(clear.status, 200, await clear.clone().text());
    const cleared = await clear.json();

    let draft = { content: "要移动的日记", version: null };
    if (saved) {
      const save = await f.send("PUT", at(source), draft);
      assert.equal(save.status, 200, await save.clone().text());
      draft = await save.json();
    }
    const move = await f.send("PATCH", at(source), {
      ...draft,
      targetDate: target,
    });
    assert.equal(move.status, 200, await move.clone().text());
    const moved = await move.json();
    assert.equal(moved.content, draft.content);
    assert.notEqual(moved.version, cleared.version);
    assert.deepEqual(await (await f.send("GET", at(source))).json(), {
      note: { content: "", version: null },
    });
    assert.deepEqual(await (await f.send("GET", at(target))).json(), {
      note: moved,
    });

    const staleTargetSave = await f.send("PUT", at(target), {
      content: "清空前打开的草稿",
      version: cleared.version,
    });
    assert.equal(staleTargetSave.status, 409);
    assert.deepEqual(await (await f.send("GET", at(target))).json(), {
      note: moved,
    });
  }
});
