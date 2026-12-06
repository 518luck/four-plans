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
