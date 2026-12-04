import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformWithOxc } from "vite";

// Node strips TypeScript types but needs the project's JSX transform for this file.
const source = new URL("../src/interactions.tsx", import.meta.url);
const { code } = await transformWithOxc(
  await readFile(source, "utf8"),
  fileURLToPath(source),
);
const hook = registerHooks({
  load(url, context, nextLoad) {
    if (url === source.href) {
      return { format: "module", source: code, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { createBoopFaceScheduler } = await import(source.href);
hook.deregister();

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
  assert.deepEqual(actions, ["success", "smug-bounce", "bounce", "wink", "success"]);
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
