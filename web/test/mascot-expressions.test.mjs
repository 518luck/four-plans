import assert from "node:assert/strict";
import { test } from "node:test";
import {
  expressions,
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
      }),
    ),
    { success: 10, love: 0.5, affirm: 3 },
  );
  const defaults = Object.fromEntries(
    expressions.map((item) => [item.value, item.initial]),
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
  t.after(() => {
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
