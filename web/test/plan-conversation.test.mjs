import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseOpening,
  rememberOpening,
  reminderAt,
  sampleIdleTiming,
  smallTalkLines,
  smallTalkText,
} from "../../shared/planConversation.mts";

import {
  conversationPaces,
  personalities,
} from "../../shared/mascotPersonalities.mts";

const date = "2026-10-13";
const now = Date.parse(date + "T12:00:00+08:00");
const seen = { date, focus: false, taskIds: [] };
const socialIdle = { allowSmallTalk: true };
const quietIdle = { allowSmallTalk: false };
const focus = { title: "整理周报", id: "a", date, priority: true, version: 3 };
const reminder = {
  title: "看样稿",
  id: "b",
  date: "2026-10-12",
  reminderDate: date,
  reminderTime: "12:15",
  reminderAdvance: 15,
  version: 1,
};
const choose = (tasks, idle, previous = seen, since = now - 1000) =>
  chooseOpening(
    { date, buckets: { today: tasks }, carryovers: [] },
    previous,
    since,
    now,
    idle ? socialIdle : null,
  );

test("each personality can choose a shorter wait, a longer wait, or a quiet pause", () => {
  for (const pace of Object.values(conversationPaces)) {
    const sample = (when, whether) => {
      const draws = [when, whether];
      return sampleIdleTiming(pace, () => draws.shift());
    };
    const early = sample(0.1, 0);
    const late = sample(0.9, 0);
    assert.ok(pace.idleSeconds[0] * 1000 <= early.waitMs);
    assert.ok(early.waitMs < late.waitMs);
    assert.ok(late.waitMs <= pace.idleSeconds[1] * 1000);
    assert.equal(late.allowSmallTalk, true);
    assert.deepEqual(sample(0.9, 0.99), { ...late, allowSmallTalk: false });
  }
});

test("a quiet pause skips casual chat but can still bring up a focus or a due reminder", () => {
  const check = (tasks) =>
    chooseOpening(
      { date, buckets: { today: tasks }, carryovers: [] },
      seen,
      now - 1000,
      now,
      quietIdle,
    );
  assert.equal(check([]), null);
  assert.equal(check([focus]).opening.kind, "focus");
  assert.equal(check([focus, reminder]).opening.kind, "reminder");
});

test("each invitation picks its own spacing, which survives reloading its record", () => {
  const opening = choose([], true).opening;
  const early = rememberOpening(seen, opening, now, 0.1);
  const late = rememberOpening(seen, opening, now, 0.9);
  const [min, max] = conversationPaces.balanced.pauseMinutes;
  const at = now + ((min + max) / 2) * 60_000;
  const board = { date, buckets: { today: [] }, carryovers: [] };
  const next = (record) =>
    chooseOpening(
      board,
      JSON.parse(JSON.stringify(record)),
      at - 1000,
      at,
      socialIdle,
    );
  assert.equal(next(early).opening.kind, "smallTalk");
  assert.equal(next(late), null);
});

test("idle suggests an unfinished focus once and keeps its exact version", () => {
  assert.equal(choose([focus], false), null);
  const topic = choose([focus], true);
  assert.deepEqual(topic.opening, {
    kind: "focus",
    taskId: "a",
    version: 3,
    date,
  });
  assert.match(topic.text, /整理周报/);
  assert.equal(
    choose([focus], true, { ...seen, focus: true }).opening.kind,
    "smallTalk",
  );
  for (const change of [
    { priority: false },
    { done: true },
    { cancelledAt: date },
    { deletedAt: date },
  ])
    assert.equal(
      choose([{ ...focus, ...change }], true).opening.kind,
      "smallTalk",
    );
});

test("idle small talk fits an empty or finished day and can also be a simple remark", () => {
  for (const [tasks, scene] of [
    [[], "any"],
    [[{ ...focus, done: true }], "finished"],
    [[{ ...focus, priority: false }], "any"],
  ]) {
    assert.equal(choose(tasks, false), null);
    const { opening, text } = choose(tasks, true);
    assert.equal(opening.kind, "smallTalk");
    assert.ok(
      smallTalkLines.some(
        (line) =>
          line.id === opening.lineId &&
          line.scene === scene &&
          line.text === text,
      ),
    );
    assert.ok(
      smallTalkLines.some(
        (line) => line.scene === scene && !line.text.endsWith("？"),
      ),
    );
  }
});

test("social invitations give the user space and never delay focus or due reminders", () => {
  const first = choose([], true).opening;
  const recent = {
    ...seen,
    smallTalkIds: [first.lineId],
    lastOpeningAt: now - 1,
  };
  assert.equal(choose([], true, recent), null);
  const later = {
    ...recent,
    lastOpeningAt: now - conversationPaces.balanced.pauseMinutes[1] * 60_000,
  };
  const second = choose([], true, later).opening;
  assert.notEqual(second.lineId, first.lineId);
  const previous = { ...later, smallTalkIds: [first.lineId, second.lineId] };
  assert.equal(choose([], true, previous).opening.kind, "smallTalk");
  assert.equal(choose([focus], true, recent).opening.kind, "focus");
  assert.equal(choose([reminder], false, recent).opening.kind, "reminder");
});

test("due reminders use Shanghai time, advance and the scheduled day, and win over idle", () => {
  assert.equal(reminderAt(reminder), now);
  assert.equal(choose([focus, reminder], true).opening.taskId, "b");
  assert.equal(choose([reminder], false, seen, now), null);
  assert.equal(choose([reminder], false, { ...seen, taskIds: ["b"] }), null);
  assert.equal(choose([{ ...reminder, done: true }], false), null);
});

test("all personalities can reopen throughout the same day, rotating topics after the pool is exhausted", () => {
  for (const [id, preset] of Object.entries(personalities)) {
    const pace = conversationPaces[preset.pace];
    for (const tasks of [[], [{ ...focus, done: true }]]) {
      const board = { date, buckets: { today: tasks }, carryovers: [] };
      let previous = seen;
      for (let n = 0; n < 12; n++) {
        const at = now + n * pace.pauseMinutes[1] * 60_000;
        const topic = chooseOpening(
          board,
          previous,
          at - 1000,
          at,
          socialIdle,
          id,
        );
        assert.equal(topic?.opening.kind, "smallTalk", id);
        const line = smallTalkLines.find(
          (line) => line.id === topic.opening.lineId,
        );
        assert.equal(topic.text, smallTalkText(line, id));
        if (id !== "easygoing") assert.notEqual(topic.text, line.text);
        const scene = n === 0 && tasks.length ? "finished" : "any";
        assert.equal(line.scene, scene);
        const eligible = smallTalkLines.filter(
          (item) =>
            item.scene === scene &&
            (id === "easygoing" || preset.lines[item.id]),
        );
        const recent = previous.smallTalkIds ?? [];
        const fresh = eligible.filter((item) => !recent.includes(item.id));
        if (fresh.length) assert.ok(fresh.includes(line));
        else
          assert.equal(
            line.id,
            recent.find((key) => eligible.some((item) => item.id === key)),
          );
        assert.notEqual(line.id, recent.at(-1));
        previous = rememberOpening(previous, topic.opening, at);
        assert.equal(
          new Set(previous.smallTalkIds).size,
          previous.smallTalkIds.length,
        );
      }
      const lastOpeningAt = now - pace.pauseMinutes[0] * 60_000;
      assert.equal(
        chooseOpening(
          board,
          { ...seen, lastOpeningAt: lastOpeningAt + 1, pauseFraction: 0 },
          now - 1000,
          now,
          socialIdle,
          id,
        ),
        null,
      );
      assert.equal(
        chooseOpening(
          board,
          { ...seen, lastOpeningAt, pauseFraction: 0 },
          now - 1000,
          now,
          socialIdle,
          id,
        )?.opening.kind,
        "smallTalk",
      );
    }
    const board = {
      date,
      buckets: { today: [focus, reminder] },
      carryovers: [],
    };
    const due = chooseOpening(
      board,
      { ...seen, lastOpeningAt: now },
      now - 1000,
      now,
      null,
      id,
    );
    assert.equal(due.opening.kind, "reminder");
    assert.ok(
      due.text.includes(reminder.title) &&
        due.text.includes(reminder.reminderTime),
    );
    const starred = chooseOpening(board, seen, now, now, socialIdle, id);
    assert.equal(starred.opening.kind, "focus");
    assert.ok(starred.text.includes(focus.title));
  }
});
