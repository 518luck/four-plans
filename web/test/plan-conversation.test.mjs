// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { reminderAt } from "../../shared/planDates.mts";
import {
  chooseOpening,
  rememberOpening,
  scanReminderWindow,
  socialOpeningDelay,
  socialOpeningReady,
  smallTalkTopic,
} from "../../shared/planConversation.mts";

import {
  personalityTuning,
  recentSmallTalk,
  conversationPaces,
  personalities,
} from "../../shared/mascotPersonalities.mts";

const welcomeOpening = smallTalkTopic({
  kind: "smallTalk",
  scene: "welcome",
  text: "昨天那首歌还在脑海里打转吗？",
  proof: "signature",
});
const date = "2026-10-13";
const now = Date.parse(date + "T12:00:00+08:00");
const seen = { date, focus: false, taskIds: [] };
const focus = { title: "整理周报", id: "a", date, importance: 5, version: 3 };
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
    { date, buckets: { today: tasks }, trash: [] },
    previous,
    since,
    now,
    idle,
  );

test("deliberate interactions can bring forward a greeting after the minimum pause", () => {
  for (const pace of Object.values(conversationPaces)) {
    const [min, max] = pace.pauseMinutes.map((minutes) => minutes * 60_000);
    const previous = { ...seen, lastOpeningAt: now, pauseFraction: 1 };
    assert.equal(
      socialOpeningReady(pace, previous, now + min - 1, true),
      false,
    );
    assert.equal(socialOpeningReady(pace, previous, now + min, true), true);
    assert.equal(socialOpeningReady(pace, previous, now + min), false);
    assert.equal(socialOpeningReady(pace, previous, now + max), true);
  }
  const custom = { pauseMinutes: [2 / 60, 8 / 60], smallTalkChance: 1 };
  assert.equal(socialOpeningDelay(custom, 0.5), 5_000);
});

test("the login welcome remains a replyable opening", () => {
  assert.equal(welcomeOpening.title, "打个招呼");
  assert.equal(welcomeOpening.text, welcomeOpening.opening.text);
  const record = rememberOpening(seen, welcomeOpening.opening, now);
  assert.equal(record.lastOpeningAt, now);
  assert.deepEqual(record.recentSmallTalk, [welcomeOpening.text]);
});

test("generated topics keep the last six lines and only mark the finished scene once", () => {
  let record = rememberOpening(
    seen,
    {
      kind: "smallTalk",
      scene: "finished",
      text: "今天收工了。",
      proof: "",
    },
    now,
  );
  for (let i = 0; i < 8; i++) {
    record = rememberOpening(
      record,
      {
        kind: "smallTalk",
        scene: "timed",
        text: `生成的搭话 ${i}`,
        proof: "",
      },
      now + i,
    );
  }
  assert.equal(record.mentionedFinishing, true);
  assert.equal(record.recentSmallTalk.length, 6);
  assert.equal(record.recentSmallTalk[0], "生成的搭话 2");
});

test("each invitation picks its own spacing, which survives reloading its record", () => {
  const early = rememberOpening(seen, welcomeOpening.opening, now, 0.1);
  const late = rememberOpening(seen, welcomeOpening.opening, now, 0.9);
  const pace = conversationPaces.balanced;
  const at = now + socialOpeningDelay(pace, 0.5);
  assert.equal(
    socialOpeningReady(pace, JSON.parse(JSON.stringify(early)), at),
    true,
  );
  assert.equal(
    socialOpeningReady(pace, JSON.parse(JSON.stringify(late)), at),
    false,
  );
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
  assert.equal(choose([focus], true, { ...seen, focus: true }), null);
  for (const change of [
    { importance: 1 },
    { done: true },
    { deletedAt: date },
  ])
    assert.equal(choose([{ ...focus, ...change }], true), null);
});

test("due reminders use Shanghai time, advance and the scheduled day, and win over idle", () => {
  assert.equal(reminderAt(reminder), now);
  assert.equal(choose([focus, reminder], true).opening.taskId, "b");
  assert.equal(choose([reminder], false, seen, now), null);
  assert.equal(choose([reminder], false, { ...seen, taskIds: ["b"] }), null);
  assert.equal(choose([{ ...reminder, done: true }], false), null);
});

test("an overdue plan in the trash cannot start a reminder conversation", () => {
  const board = { date, buckets: { today: [] }, trash: [reminder] };
  assert.equal(chooseOpening(board, seen, now - 1000, now, false), null);
});

test("a task introduced as today's focus still gets its scheduled reminder", () => {
  const task = { ...reminder, importance: 4 };
  const board = { date, buckets: { today: [task] }, trash: [] };
  const before = now - 1_000;
  const first = chooseOpening(board, seen, before - 1_000, before, true);
  assert.equal(first.opening.kind, "focus");

  const afterFocus = rememberOpening(seen, first.opening, before);
  const { topic } = scanReminderWindow(board, afterFocus, before, now, true);
  assert.equal(topic.opening.kind, "reminder");
  assert.equal(topic.opening.taskId, first.opening.taskId);

  const afterReminder = rememberOpening(afterFocus, topic.opening, now);
  assert.equal(scanReminderWindow(board, afterReminder, before, now, true).topic, null);
});

test("reminder windows stay open during blocking or missing board data and drain all due tasks", () => {
  const second = { ...reminder, id: "c" };
  const board = {
    date,
    buckets: { today: [reminder, second] },
    trash: [],
  };
  const since = now - 1000;
  const blocked = scanReminderWindow(board, seen, since, now, false);
  assert.deepEqual(blocked, { topic: null, checkedThrough: since });
  const unavailable = scanReminderWindow(
    null,
    seen,
    blocked.checkedThrough,
    now + 1000,
    true,
  );
  assert.deepEqual(unavailable, { topic: null, checkedThrough: since });

  const first = scanReminderWindow(
    board,
    seen,
    unavailable.checkedThrough,
    now + 2000,
    true,
  );
  assert.equal(first.topic.opening.taskId, "b");
  const afterFirst = rememberOpening(seen, first.topic.opening, now + 2000);
  const queued = scanReminderWindow(
    board,
    afterFirst,
    first.checkedThrough,
    now + 3000,
    false,
  );
  assert.deepEqual(queued, { topic: null, checkedThrough: since });
  const next = scanReminderWindow(
    board,
    afterFirst,
    queued.checkedThrough,
    now + 5000,
    true,
  );
  assert.equal(next.topic.opening.taskId, "c");
  const afterSecond = rememberOpening(
    afterFirst,
    next.topic.opening,
    now + 5000,
  );
  assert.deepEqual(
    scanReminderWindow(
      board,
      afterSecond,
      next.checkedThrough,
      now + 6000,
      true,
    ),
    {
      topic: null,
      checkedThrough: now + 6000,
    },
  );
});

test("a deferred reminder window does not replay yesterday's reminders after midnight", () => {
  const midnight = Date.parse(date + "T00:00:00+08:00");
  const yesterday = {
    ...reminder,
    reminderDate: "2026-10-12",
    reminderTime: "23:59",
    reminderAdvance: 0,
  };
  const today = {
    ...reminder,
    id: "c",
    reminderTime: "00:00",
    reminderAdvance: 0,
  };
  const board = { date, buckets: { today: [today] }, trash: [yesterday] };
  const since = midnight - 120_000;
  const result = scanReminderWindow(board, seen, since, midnight + 1000, true);
  assert.equal(result.topic.opening.taskId, "c");
  assert.equal(result.checkedThrough, midnight - 1);
  assert.equal(
    scanReminderWindow(
      board,
      { ...seen, taskIds: ["c"] },
      since,
      midnight + 1000,
      true,
    ).topic,
    null,
  );
});

test("默认所有性格都保留到点提醒，只有沉默寡言不发起重要计划邀请", () => {
  for (const id of Object.keys(personalities)) {
    const board = {
      date,
      buckets: { today: [focus, reminder] },
      trash: [],
    };
    const due = chooseOpening(board, seen, now - 1000, now, false, id);
    assert.equal(due.opening.kind, "reminder");
    assert.ok(
      due.text.includes(reminder.title) &&
        due.text.includes(reminder.reminderTime),
    );
    const starred = chooseOpening(
      board,
      seen,
      now,
      now,
      personalityTuning(id).proactive,
      id,
    );
    if (id === "quiet") {
      assert.equal(starred, null);
      continue;
    }
    assert.equal(starred.opening.kind, "focus");
    assert.ok(starred.text.includes(focus.title));
  }
});

test("主动开关能覆盖随和和沉默寡言的默认行为，开关不影响到点提醒", () => {
  const board = { date, buckets: { today: [focus, reminder] }, trash: [] };
  const overrides = {
    quiet: { proactive: true },
    easygoing: { proactive: false },
  };
  for (const id of Object.keys(overrides)) {
    const tuning = personalityTuning(id, overrides);
    const topic = chooseOpening(
      board,
      seen,
      now,
      now,
      tuning.proactive,
      id,
      tuning,
    );
    assert.equal(topic?.opening.kind, id === "quiet" ? "focus" : undefined);
    assert.equal(
      chooseOpening(board, seen, now - 1000, now, tuning.proactive, id, tuning)
        .opening.kind,
      "reminder",
    );
  }
});

test("搭话记录只保留配置的条数，设为零时不保留记录", () => {
  let history = seen;
  const offer = (text) => ({
    kind: "smallTalk",
    scene: "timed",
    text,
    proof: "",
  });
  for (let i = 0; i < 14; i++)
    history = rememberOpening(
      history,
      offer("第" + i + "条"),
      now + i,
      0.2,
      12,
    );
  assert.equal(history.recentSmallTalk.length, 12);
  assert.deepEqual(recentSmallTalk(history.recentSmallTalk, 2), [
    "第12条",
    "第13条",
  ]);
  assert.deepEqual(recentSmallTalk(history.recentSmallTalk, 0), []);
  assert.deepEqual(
    rememberOpening(history, offer("不记录"), now + 15, 0.2, 0).recentSmallTalk,
    [],
  );
});
