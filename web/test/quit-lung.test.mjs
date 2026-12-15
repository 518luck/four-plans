import assert from "node:assert/strict";
import { test } from "node:test";
import { lungFrame, lungStages } from "../src/quitLungTimeline.ts";

test("肺部演示的三个跳转点分别显示吸烟前、持续吸烟和戒烟后", () => {
  const marks = [0, 50, 100].map(lungFrame);
  assert.deepEqual(
    marks.map(({ stage }) => lungStages[stage].label),
    ["吸烟前", "持续吸烟", "戒烟后"],
  );
  const [before, smoking, after] = marks;
  assert.equal(before.exposure, 0);
  assert.equal(smoking.exposure, 1);
  assert.ok(
    after.exposure > before.exposure && after.exposure < smoking.exposure,
  );
});

test("正向播放先加重再减轻，反向拖动可重现相同的帧", () => {
  const frames = Array.from({ length: 101 }, (_, progress) =>
    lungFrame(progress),
  );
  for (let i = 1; i < frames.length; i++) {
    const change = frames[i].exposure - frames[i - 1].exposure;
    assert.ok(i <= 50 ? change >= 0 : change <= 0);
  }
  for (let i = 100; i >= 0; i--) assert.deepEqual(lungFrame(i), frames[i]);
});
