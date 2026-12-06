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
    (await f.send("PUT", day, { content: "日记", version: 0 })).status,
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
    note: { content: "", version: 0 },
  });
  assert.deepEqual(await json("GET", month), []);

  const draft = { content: "第一版日记", version: 0 };
  assert.deepEqual(await json("PUT", day, draft), { ...draft, version: 1 });
  assert.equal((await json("PUT", day, draft, 409)).code, "note_changed");
  await json("PUT", day, { content: "修改后", version: 1 });
  await json("PUT", diary + "?date=2026-10-12", {
    content: "更早的记录",
    version: 0,
  });
  await json("PUT", diary + "?date=2026-09-30", {
    content: "上个月的记录",
    version: 0,
  });

  assert.deepEqual(await json("GET", day), {
    note: { content: "修改后", version: 2 },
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
