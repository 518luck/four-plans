// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { createBoopFaceScheduler } from "../src/boopFaceScheduler.ts";

test("greetings respond immediately and avoid the last three actions", () => {
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => 0,
    () => 0,
  );
  for (let i = 0; i < 5; i++) {
    schedule("greet", (action) => actions.push(action));
  }
  assert.deepEqual(actions, ["wink", "love", "bounce", "smug-bounce", "wink"]);
});

test("task completion avoids the last three actions", () => {
  let now = 0;
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => now,
    () => 0,
  );
  for (let i = 0; i < 5; i++) {
    schedule("task_done", (action) => actions.push(action));
    now += 28_000;
  }
  assert.deepEqual(actions, [
    "success",
    "smug-bounce",
    "bounce",
    "wink",
    "success",
  ]);
});

test("task completion respects the cooldown after an expression", () => {
  let now = 0;
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => now,
    () => 0,
  );
  const play = (action) => actions.push(action);
  schedule("task_done", play);
  now = 27_999;
  schedule("task_done", play);
  now = 28_000;
  schedule("task_done", play);
  schedule("greet", play);
  now = 55_999;
  schedule("task_done", play);
  assert.deepEqual(actions, ["success", "smug-bounce", "wink"]);
});

test("blocked cues and missed rolls leave the next eligible cue available", () => {
  let roll = 0.35;
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => 0,
    () => roll,
  );
  const play = (action) => actions.push(action);
  schedule("task_done", play);
  roll = 0;
  const disabled = Object.fromEntries(
    ["success", "smug-bounce", "bounce", "wink", "smug"].map((action) => [
      action,
      { enabled: false, scenes: ["task_done"] },
    ]),
  );
  schedule("task_done", play, disabled);
  schedule("task_done", play);
  assert.deepEqual(actions, ["success"]);
});

test("feedback bypasses cooldown and updates both history and cooldown", () => {
  let now = 0;
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => now,
    () => 0,
  );
  const play = (action) => actions.push(action);
  schedule("task_done", play);
  now = 27_999;
  schedule("affirm", play);
  schedule("affirm", play);
  now = 28_000;
  schedule("task_done", play);
  now = 55_999;
  schedule("task_done", play);
  assert.deepEqual(actions, ["success", "affirm", "affirm", "smug-bounce"]);
});

test("chat moods play during other activity and still suppress nearby ambient cues", () => {
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => 0,
    () => 0,
  );
  const play = (action) => actions.push(action);
  for (const scene of ["input", "waiting", "listening", "success", "wary"]) {
    schedule(scene, play);
    schedule("task_done", play);
  }
  assert.deepEqual(actions, [
    "input",
    "waiting-bloom",
    "listening",
    "success",
    "wary",
  ]);
});

test("触发场景可以单独替换、关闭和连续播放同一项", () => {
  const play = createBoopFaceScheduler();
  const actions = [];
  const receive = (action) => actions.push(action);
  const rules = {
    affirm: { enabled: false, scenes: ["affirm"] },
    love: { enabled: true, scenes: ["affirm"] },
  };
  play("affirm", receive, rules);
  play("affirm", receive, rules);
  rules.love.enabled = false;
  play("affirm", receive, rules);
  assert.deepEqual(actions, ["love", "love"]);
});
