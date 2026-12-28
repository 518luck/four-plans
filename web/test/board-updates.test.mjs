// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { BoardUpdates } from "../src/boardUpdates.ts";

const date = "2026-10-18";
const task = (id, extra = {}) => ({
  id,
  title: id,
  notes: "",
  bucket: "today",
  date,
  done: false,
  importance: 1,
  version: 1,
  createdAt: `${date}T01:00:00Z`,
  updatedAt: `${date}T01:00:00Z`,
  ...extra,
});
function board(tasks = [], extra = {}) {
  return {
    date,
    buckets: { today: tasks, three: [], week: [], month: [] },
    trash: [],
    recurringPlans: [],
    endedRecurringPlans: [],
    syncedAt: `${date}T01:00:00Z`,
    statistics: {
      totalPlans: tasks.length,
      completedPlans: tasks.filter((t) => t.done).length,
      completionRate: 0,
      longestStreak: 0,
      currentStreak: 0,
      estimatedCompletions: 0,
      start: date,
      end: date,
      days: [],
      years: [2026],
    },
    ...extra,
  };
}
function fixture(tasks, extra) {
  const updates = new BoardUpdates();
  updates.replace(board(tasks, extra));
  return updates;
}
const find = (updates, id) =>
  updates.snapshot().buckets.today.find((t) => t.id === id);

test("同名的计划标签和博客标签各自更新，保留正在提交的计划修改", () => {
  const item = task("a");
  const plan = { id: "p", scope: "plan", name: "学习", color: "#123abc" };
  const blog = { ...plan, id: "b", scope: "blog" };
  const updates = fixture([item], { tags: [plan] });
  updates.begin(item, { tagIds: [plan.id] });
  updates.setTag(blog);
  const edited = { ...blog, color: "#abc123" };
  updates.setTag(edited);
  assert.deepEqual(updates.snapshot().tags, [plan, edited]);
  assert.deepEqual(find(updates, item.id).tagIds, [plan.id]);
  updates.finish(item.id);
  assert.deepEqual(updates.snapshot().tags, [plan, edited]);
});

test("one failed request cannot roll back another task's successful completion", () => {
  const a = task("a"),
    b = task("b");
  const updates = fixture([a, b]);
  updates.begin(a, { done: true });
  updates.begin(b, { done: true });
  updates.finish("b", { ...b, done: true, version: 2 });
  updates.finish("a");
  assert.equal(find(updates, "a").done, false);
  assert.equal(find(updates, "b").done, true);
  assert.equal(find(updates, "b").version, 2);
  assert.equal(updates.snapshot().statistics.completedPlans, 1);
});

test("rollback preserves another in-flight optimistic update in either response order", () => {
  const a = task("a"),
    b = task("b");
  const updates = fixture([a, b]);
  updates.begin(a, { done: true });
  updates.begin(b, { done: true });
  updates.finish("a");
  assert.equal(find(updates, "a").done, false);
  assert.equal(find(updates, "b").done, true);
  updates.finish("b", { ...b, done: true, version: 2 });
  assert.equal(updates.snapshot().statistics.completedPlans, 1);
});

test("refresh rebases pending changes without counting a server-confirmed completion twice", () => {
  const a = task("a"),
    b = task("b");
  const updates = fixture([a, b]);
  updates.begin(a, { done: true });
  updates.begin(b, { done: true });
  updates.replace(board([{ ...a, done: true, version: 2 }, b]));
  assert.equal(updates.snapshot().statistics.completedPlans, 2);
  assert.equal(find(updates, "b").done, true);
  updates.finish("a", { ...a, done: true, version: 2 });
  updates.finish("b");
  assert.equal(updates.snapshot().statistics.completedPlans, 1);
});

test("rescheduling a trashed plan uses authoritative placement without duplicating it", () => {
  const overdue = task("overdue", { bucket: "three", date: "2026-10-10" });
  const updates = fixture([], { trash: [overdue] });
  updates.begin(overdue, {
    bucket: "three",
    date: "2026-10-19",
  });
  assert.equal(updates.snapshot().buckets.three.length, 0);
  const moved = { ...overdue, date: "2026-10-19", version: 2 };
  updates.finish(overdue.id, moved);
  const authoritative = board();
  authoritative.buckets.three = [moved];
  updates.replace(authoritative);
  assert.equal(updates.snapshot().trash.length, 0);
  assert.deepEqual(updates.snapshot().buckets.three, [moved]);
});

test("moving a today task to tomorrow removes it as soon as the saved board arrives", () => {
  const a = task("a");
  const updates = fixture([a]);
  updates.begin(a, { date: "2026-10-19" });
  updates.finish("a", { ...a, date: "2026-10-19", version: 2 });
  updates.replace(board([]));
  assert.equal(updates.snapshot().buckets.today.length, 0);
});

test("拖回原格时，等待服务器确认期间保留有效的截止日期", () => {
  const item = task("a", { bucket: "week", deadline: date });
  const updates = fixture([item]);
  updates.begin(item, { bucket: "week", date, deadline: "" });
  assert.equal(find(updates, "a").deadline, date);
  updates.finish(item.id);
  assert.deepEqual(find(updates, "a"), item);
  const saved = task("a", { bucket: "week", version: 2 });
  updates.begin(item, { bucket: "week", date, deadline: "" });
  updates.finish(item.id, saved);
  assert.deepEqual(find(updates, "a"), saved);
});

test("修改截止日成功后即使看板刷新失败也保留新日期和版本", () => {
  const item = task("a", { bucket: "week", deadline: date });
  const updates = fixture([item]);
  const saved = { ...item, deadline: "2026-10-21", version: 2 };
  updates.begin(item, { deadline: saved.deadline });
  updates.finish(item.id, saved);
  assert.deepEqual(find(updates, "a"), saved);
});

test("moving a task waits for the board to confirm its new bucket", () => {
  const original = task("a");
  const updates = fixture([original]);
  const moved = { ...original, bucket: "three", version: 2 };
  updates.begin(original, { bucket: "three" });
  assert.equal(find(updates, "a").bucket, "today");
  updates.finish("a", moved);
  assert.equal(find(updates, "a").bucket, "today");
  const canonical = board([]);
  canonical.buckets.three = [moved];
  updates.replace(canonical);
  assert.equal(updates.snapshot().buckets.today.length, 0);
  assert.deepEqual(updates.snapshot().buckets.three, [moved]);
});

test("an optimistic importance change sorts the task without changing other ratings and rolls back on failure", () => {
  const a = task("a", { importance: 3 }),
    b = task("b");
  const updates = fixture([a, b]);
  updates.begin(b, { importance: 5 });
  assert.deepEqual(
    updates.snapshot().buckets.today.map((task) => task.id),
    ["b", "a"],
  );
  assert.equal(find(updates, "a").importance, 3);
  updates.finish("b");
  assert.deepEqual(
    updates.snapshot().buckets.today.map((task) => task.id),
    ["a", "b"],
  );
  assert.equal(find(updates, "b").importance, 1);
});

test("saving a task without a reminder clears the previous optional fields before the next refresh", () => {
  const saved = task("a", { version: 2, reminderAdvance: 0 });
  const original = {
    ...saved,
    version: 1,
    reminderDate: date,
    reminderTime: "09:00",
    remindedAt: `${date}T01:00:00Z`,
  };
  const updates = fixture([original]);
  updates.begin(original, { reminderTime: "" });
  updates.finish("a", saved);
  assert.deepEqual(find(updates, "a"), saved);
});

test("the sidebar drops a cancelled, moved or completed reminder even if the refresh fails", () => {
  const original = task("a", { reminderTime: "11:00", reminderDate: date });
  const nextReminder = {
    taskId: original.id,
    title: original.title,
    at: `${date}T03:00:00.000Z`,
  };
  for (const change of [
    { reminderTime: "" },
    { done: true },
    { reminderTime: "12:00" },
    { date: "2026-10-19", reminderDate: "2026-10-19" },
  ]) {
    const updates = fixture([original], { nextReminder });
    updates.begin(original, change);
    updates.finish(original.id, { ...original, ...change, version: 2 });
    assert.equal(updates.snapshot().nextReminder, undefined);
  }
});

test("the sidebar keeps unrelated reminders, rolls back failures and reflects a renamed task", () => {
  const original = task("a", { reminderTime: "11:00" });
  const sameTitle = { ...original, id: "b" };
  const nextReminder = {
    taskId: original.id,
    title: original.title,
    at: `${date}T03:00:00.000Z`,
  };
  const updates = fixture([original, sameTitle], { nextReminder });
  updates.begin(sameTitle, { done: true });
  updates.finish("b", { ...sameTitle, done: true, version: 2 });
  assert.deepEqual(updates.snapshot().nextReminder, nextReminder);
  updates.begin(original, { done: true });
  assert.equal(updates.snapshot().nextReminder, undefined);
  updates.finish("a");
  assert.deepEqual(updates.snapshot().nextReminder, nextReminder);
  updates.begin(original, { title: "更新标题" });
  updates.finish("a", { ...original, title: "更新标题", version: 2 });
  assert.deepEqual(updates.snapshot().nextReminder, {
    ...nextReminder,
    title: "更新标题",
  });
});

test("pending changes from another date do not leak into the current view", () => {
  const a = task("a");
  const updates = fixture([a]);
  updates.begin(a, { done: true });
  updates.replace(board([a], { date: "2026-10-19" }));
  assert.equal(find(updates, "a").done, false);
});

test("logging out discards pending state and ignores late responses", () => {
  const a = task("a");
  const updates = fixture([a]);
  updates.begin(a, { done: true });
  updates.clear();
  updates.finish("a", { ...a, done: true, version: 2 });
  assert.equal(updates.snapshot(), null);
});

test("reminder preferences survive subsequent task snapshots", () => {
  const a = task("a");
  const updates = fixture([a]);
  const settings = { enabled: false, webhookUrl: "", defaultAdvance: 5 };
  updates.setReminderSettings(settings);
  updates.begin(a, { done: true });
  updates.finish("a");
  assert.deepEqual(updates.snapshot().reminderSettings, settings);
});

test("a late PATCH cannot overwrite a newer confirmed version", () => {
  const a = task("a");
  const updates = fixture([a]);
  updates.begin(a, { done: true });
  updates.replace(
    board([{ ...a, title: "newer title", version: 3, importance: 4 }]),
  );
  updates.finish("a", { ...a, title: "old title", done: true, version: 2 });
  assert.equal(find(updates, "a").version, 3);
  assert.equal(find(updates, "a").title, "newer title");
  assert.equal(find(updates, "a").done, false);
  assert.equal(find(updates, "a").importance, 4);
});

test("a late PATCH cannot change a newly opened session after clear", () => {
  const a = task("a");
  const updates = fixture([a]);
  updates.begin(a, { done: true });
  updates.clear();
  updates.replace(board([{ ...a, title: "new session" }]));
  updates.finish("a", { ...a, done: true, version: 2 });
  assert.equal(find(updates, "a").title, "new session");
  assert.equal(find(updates, "a").done, false);
});

test("background refresh reuses unchanged board data but never hides changed settings or tasks", () => {
  const updates = fixture([task("a")]);
  const before = updates.snapshot();
  const refreshed = structuredClone(before);
  refreshed.syncedAt = date + "T02:00:00Z";
  updates.replace(refreshed);
  assert.equal(updates.snapshot(), before);
  updates.replace({ ...refreshed, recurringCutoffTime: "07:30" });
  assert.equal(updates.snapshot().recurringCutoffTime, "07:30");
  updates.replace(
    board([task("a", { title: "renamed" })], { recurringCutoffTime: "07:30" }),
  );
  assert.equal(find(updates, "a").title, "renamed");
});
