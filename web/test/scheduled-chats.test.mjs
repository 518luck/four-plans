// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  beijingTime,
  diaryNextRun,
  nextChatRun,
} from "../../shared/chatSchedule.mts";
import {
  changeRepeat,
  formatRunTime,
  repeatLabel,
  runPreview,
} from "../src/scheduledChatView.ts";

test("repeating schedules are evaluated against Beijing time across day, weekend and year boundaries", () => {
  const run = (input, now) =>
    nextChatRun({ time: "00:00", ...input }, new Date(now));
  const friday = "2026-12-11T00:00:00+08:00";
  assert.equal(run({ repeat: "weekdays" }, friday), "2026-12-13T16:00:00.000Z");
  assert.equal(
    run({ repeat: "weekly", weekdays: [5] }, friday),
    "2026-12-17T16:00:00.000Z",
  );
  assert.equal(
    run({ repeat: "weekly", weekdays: [2, 7] }, friday),
    "2026-12-12T16:00:00.000Z",
  );
  assert.equal(
    run({ repeat: "daily" }, "2026-12-31T15:59:59Z"),
    "2026-12-31T16:00:00.000Z",
  );
  assert.equal(run({ repeat: "once", date: "2026-12-11" }, friday), null);
  assert.equal(
    run({ repeat: "once", date: "2026-12-12" }, friday),
    "2026-12-11T16:00:00.000Z",
  );
  for (const [date, next] of [
    ["2026-01-31", "2026-02-28"],
    ["2028-01-31", "2028-02-29"],
    ["2028-02-29", "2028-03-31"],
    ["2026-12-31", "2027-01-31"],
    ["2026-02-05", "2026-02-28"],
  ]) {
    assert.equal(
      run(
        { repeat: "monthly", day: 31, time: "09:00" },
        date + "T09:00:00+08:00",
      ),
      next + "T01:00:00.000Z",
    );
  }
});

test("the editor, task list and diary use the same calendar even on devices outside China", () => {
  const now = new Date("2026-12-12T16:01:00Z");
  assert.equal(beijingTime(now), "00:01");
  assert.equal(changeRepeat("once", "00:00", now).date, "2026-12-14");
  assert.equal(changeRepeat("once", "09:00", now).date, "2026-12-13");
  assert.equal(repeatLabel(changeRepeat("weekly", "09:00", now)), "每周日");
  assert.equal(
    repeatLabel(changeRepeat("monthly", "09:00", now)),
    "每月 13 日",
  );
  assert.equal(
    formatRunTime("2026-12-13T16:00:00Z", "2026-12-13"),
    "明天 00:00",
  );
  assert.equal(
    formatRunTime("2026-12-12T15:59:00Z", "2026-12-13"),
    "昨天 23:59",
  );
  const diary = {
    date: "2026-12-31",
    enabled: true,
    time: "22:00",
    state: "idle",
  };
  assert.equal(diaryNextRun(diary), "2026-12-31T14:00:00.000Z");
  assert.equal(
    diaryNextRun({ ...diary, state: "saved" }),
    "2027-01-01T14:00:00.000Z",
  );
  assert.equal(diaryNextRun({ ...diary, enabled: false }), null);
});

test("run history and notifications show the opening line without Markdown heading markers", () => {
  assert.equal(runPreview("\n## **今天的计划**\n\n正文"), "今天的计划");
  assert.equal(runPreview("查看 `README.md`"), "查看 README.md");
});

test("diary list shows the next selected day including today's pending note and completed one-offs", () => {
  const diary = {
    enabled: true,
    time: "21:45",
    date: "2026-12-11",
    state: "idle",
  };
  const next = (rule, extra = {}) => diaryNextRun({ ...diary, rule, ...extra });
  assert.equal(
    next({ repeat: "weekly", weekdays: [1, 3] }),
    "2026-12-14T13:45:00.000Z",
  );
  assert.equal(
    next({ repeat: "weekdays" }, { state: "ai" }),
    "2026-12-14T13:45:00.000Z",
  );
  assert.equal(
    next({ repeat: "monthly", day: 31 }, { date: "2027-02-01" }),
    "2027-02-28T13:45:00.000Z",
  );
  assert.equal(
    next({ repeat: "once", date: diary.date }),
    "2026-12-11T13:45:00.000Z",
  );
  assert.equal(
    next({ repeat: "once", date: diary.date }, { state: "failed" }),
    null,
  );
  assert.equal(next({ repeat: "once", date: "2026-12-10" }), null);
});
