import assert from "node:assert/strict";
import { test } from "node:test";
import { createBoopFaceScheduler } from "../src/boopFaceScheduler.ts";

test("greetings respond immediately and avoid the last three actions", () => {
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => 0,
    () => 0,
  );
  for (let i = 0; i < 5; i++) {
    schedule({ kind: "greet" }, (action) => actions.push(action));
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
    schedule({ kind: "task_done" }, (action) => actions.push(action));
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
  schedule({ kind: "task_done" }, play);
  now = 27_999;
  schedule({ kind: "task_done" }, play);
  now = 28_000;
  schedule({ kind: "task_done" }, play);
  schedule({ kind: "greet" }, play);
  now = 55_999;
  schedule({ kind: "task_done" }, play);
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
  schedule({ kind: "task_done" }, play);
  roll = 0;
  schedule({ kind: "task_done" }, play, false);
  schedule({ kind: "greet" }, play, false);
  schedule({ kind: "task_done" }, play);
  assert.deepEqual(actions, ["success"]);
});

test("feedback bypasses cooldown and priority guards and updates both history and cooldown", () => {
  let now = 0;
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => now,
    () => 0,
  );
  const play = (action) => actions.push(action);
  schedule({ kind: "task_done" }, play);
  now = 27_999;
  schedule({ kind: "feedback", action: "affirm" }, play, false);
  schedule({ kind: "feedback", action: "affirm" }, play, false);
  now = 28_000;
  schedule({ kind: "task_done" }, play);
  now = 55_999;
  schedule({ kind: "task_done" }, play);
  assert.deepEqual(actions, ["success", "affirm", "affirm", "smug-bounce"]);
});

test("chat moods play during other activity and still suppress nearby ambient cues", () => {
  const actions = [];
  const schedule = createBoopFaceScheduler(
    () => 0,
    () => 0,
  );
  const play = (action) => actions.push(action);
  for (const action of ["input", "waiting-bloom", "love", "success", "wary"]) {
    schedule({ kind: "feedback", action }, play, false);
    schedule({ kind: "task_done" }, play);
  }
  assert.deepEqual(actions, [
    "input",
    "waiting-bloom",
    "love",
    "success",
    "wary",
  ]);
});
