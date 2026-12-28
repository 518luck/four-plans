// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  expressions,
  expressionRange,
  defaultRule,
  sceneOptions,
  actionsForScene,
  readExpressionRules,
  startActivity,
  playExpression,
  readExpressions,
} from "../src/mascotExpressions.ts";

test("表情偏好逐项校验秒数、步长和播放次数", () => {
  assert.deepEqual(readExpressions(null), {});
  assert.deepEqual(readExpressions("{"), {});
  assert.deepEqual(
    readExpressions(
      JSON.stringify({
        success: 10,
        love: 0.5,
        bow: 0,
        "smug-bounce": 1,
        failure: 2.2,
        wary: 1.5,
        affirm: 3,
        wink: 1.5,
        bounce: 4,
        input: 2,
        sleep: 600,
        listening: 31,
        wake: 4,
      }),
    ),
    { success: 10, love: 0.5, affirm: 3, input: 2, sleep: 600 },
  );
  const defaults = Object.fromEntries(
    expressions
      .filter(expressionRange)
      .map((item) => [item.value, item.initial]),
  );
  assert.deepEqual(readExpressions(JSON.stringify(defaults)), defaults);
});

function avatar(phase = "end") {
  return Object.assign(new EventTarget(), {
    isConnected: true,
    actions: [],
    async play(action) {
      this.actions.push(action);
      await Promise.resolve();
      this.dispatchEvent(
        new CustomEvent("action-state", { detail: { action, phase } }),
      );
    },
  });
}

test("只给当前头像设置纯停留毫秒数，未修改的表情用默认值", async () => {
  const face = avatar();
  const preview = avatar();
  await playExpression(face, "success", {});
  await playExpression(preview, "success", { success: 5.5 });
  assert.equal(face.expressionHolds.success, 4000);
  assert.equal(preview.expressionHolds.success, 5500);
  assert.deepEqual(preview.actions, ["success"]);
});

test("完整动作按设置重复，被打断或减少动态效果时不重播", async (t) => {
  let reduced = false;
  globalThis.window = { matchMedia: () => ({ matches: reduced }) };
  t.onTestFinished(() => {
    delete globalThis.window;
  });
  const face = avatar();
  await playExpression(face, "affirm", { affirm: 3 });
  assert.deepEqual(face.actions, ["affirm", "affirm", "affirm"]);
  const stopped = avatar("cancel");
  await playExpression(stopped, "wink", { wink: 3 });
  assert.deepEqual(stopped.actions, ["wink"]);
  reduced = true;
  await playExpression(face, "bounce", { bounce: 2 });
  assert.deepEqual(face.actions, ["affirm", "affirm", "affirm", "bounce"]);
});

test("33 种表情都有默认场景或由待机、睡眠、唤醒状态控制", () => {
  assert.equal(expressions.length, 33);
  assert.equal(new Set(expressions.map((item) => item.value)).size, 33);
  for (const item of expressions) {
    const defaults = defaultRule(item.value);
    const options = sceneOptions(item);
    if (!options.length) {
      assert.ok(["idle", "sleep", "wake"].includes(item.value));
      continue;
    }
    assert.ok(defaults.scenes.length);
    for (const scene of defaults.scenes) {
      assert.ok(options.includes(scene));
      assert.ok(actionsForScene(scene, {}).includes(item.value));
      assert.ok(
        !actionsForScene(scene, {
          [item.value]: { ...defaults, enabled: false },
        }).includes(item.value),
      );
    }
  }
});

test("场景配置忽略无关和重复选项，停用时保留选择", () => {
  const rules = readExpressionRules(
    JSON.stringify({
      love: { enabled: false, scenes: ["input", "affirm", "affirm"] },
      input: { enabled: true, scenes: ["success"] },
      shake: { enabled: true, scenes: ["affirm", "failure"] },
      wake: { enabled: false, scenes: [] },
      bogus: { enabled: true, scenes: ["affirm"] },
    }),
  );
  assert.deepEqual(rules, {
    love: { enabled: false, scenes: ["affirm"] },
    shake: { enabled: true, scenes: ["affirm", "failure"] },
    wake: { enabled: false, scenes: [] },
  });
  assert.deepEqual(actionsForScene("affirm", rules), ["affirm", "shake"]);
  assert.ok(!actionsForScene("greet", rules).includes("love"));
  assert.deepEqual(readExpressionRules("["), {});
});

test("等待、输入、听写和说话跟随状态，提前停止清除计时器", (t) => {
  const timers = new Map();
  globalThis.window = {
    setTimeout(fn, ms) {
      timers.set(ms, fn);
      return ms;
    },
    clearTimeout(ms) {
      timers.delete(ms);
    },
  };
  t.onTestFinished(() => {
    delete globalThis.window;
  });
  const events = [];
  const face = {
    startWaiting({ variant }) {
      events.push(variant);
    },
    startListening() {
      events.push("listen");
    },
    startSpeaking() {
      events.push("speak");
    },
    input() {
      events.push("input");
    },
    reset() {
      events.push("end");
    },
  };
  for (const variant of ["spin", "wrap", "wave", "bloom", "cross"]) {
    const stop = startActivity(face, "waiting-" + variant, {});
    assert.equal(timers.size, 0);
    assert.equal(events.at(-1), variant);
    stop();
    assert.equal(events.at(-1), "end");
  }
  const stop = startActivity(face, "input", { input: 4 });
  assert.equal(timers.size, 1);
  stop();
  assert.equal(timers.size, 0);
  startActivity(face, "listening", { listening: 2 });
  timers.get(2000)();
  startActivity(face, "speaking", {})();
  assert.deepEqual(events.slice(-6), [
    "input",
    "end",
    "listen",
    "end",
    "speak",
    "end",
  ]);
});
