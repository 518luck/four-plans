import assert from "node:assert/strict";
import test from "node:test";
import { diaryGears } from "../src/diaryGears.ts";

test("转动任意角度时，轮系节圆相切，齿尖与齿槽交错，接触点线速度一致", () => {
  for (const [i, b] of diaryGears.entries()) {
    if (!i) continue;
    const a = diaryGears[i - 1];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    assert.ok(Math.abs(Math.hypot(dx, dy) - a.teeth - b.teeth) < 1e-8);
    assert.ok(Math.abs(a.ratio * a.teeth + b.ratio * b.teeth) < 1e-8);
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    for (const turn of [-170, 0, 8.3, 720]) {
      const sum =
        ((angle - a.phase - turn * a.ratio) * a.teeth) / 360 +
        ((angle + 180 - b.phase - turn * b.ratio) * b.teeth) / 360;
      assert.ok(Math.abs(sum - Math.floor(sum) - 0.5) < 1e-8);
    }
  }
});
