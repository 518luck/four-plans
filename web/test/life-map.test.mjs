import assert from "node:assert/strict";
import test from "node:test";
import {
  mapPoint,
  dayNumber,
  byDate,
  zoomAt,
} from "../src/life-map/geometry.ts";
import { sampleRoad } from "../src/life-map/paintMap.ts";

test("a picked day survives resizing and zoom across a leap day", () => {
  const left = dayNumber("2028-02-19");
  const point = mapPoint(left, 30, 100 / 300, 0.61);
  assert.deepEqual(point, { targetOn: "2028-02-29", y: 0.61 });
  const view = zoomAt(left, 30, 1, 1 / 3);
  assert.deepEqual(mapPoint(view.left, view.span, 320 / 960, 0.61), point);
  assert.equal(mapPoint(left, 30, 0.4, 1).targetOn, "2028-03-02");
});
test("zoom stops at 30 days and a year", () => {
  let view = { left: 0, span: 30 };
  for (const span of [90, 180, 365, 365]) {
    view = zoomAt(view.left, view.span, 1, 0.5);
    assert.equal(view.span, span);
  }
  assert.equal(zoomAt(0, 30, -1, 0.2).span, 30);
});
test("inserting a flag between future stops sorts by date and keeps same-day order", () => {
  const stops = ["2026-12-31", "2027-02-01", "2027-01-01", "2027-01-01"].map(
    (targetOn, id) => ({ targetOn, id }),
  );
  assert.deepEqual(
    stops.sort(byDate).map((s) => s.id),
    [0, 2, 3, 1],
  );
});
test("valley turns reach the flag bases and widen toward the foreground", () => {
  const road = sampleRoad(
    [
      [0, 120],
      [78, 170],
      [35, 203],
      [150, 242],
    ],
    150,
    300,
    1,
  );
  assert.deepEqual(road[0].slice(0, 2), [0, 120]);
  assert.deepEqual(road.at(-1).slice(0, 2), [150, 242]);
  assert.ok(road.at(-1)[2] > road[0][2] * 3);
  assert.ok(road.some(([x], i) => i && x < road[i - 1][0]));
});
