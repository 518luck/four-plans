import assert from "node:assert/strict";
import test from "node:test";
import {
  mapPoint,
  markerPoint,
  pointStyle,
  routePath,
} from "../src/life-map/geometry.ts";

test("the same spot on a phone and a zoomed canvas points to the same place", () => {
  const phone = mapPoint(80 / 320, 135 / 180);
  const zoomed = mapPoint(480 / 1920, 810 / 1080);
  assert.deepEqual(phone, zoomed);
  assert.deepEqual(pointStyle(zoomed), { left: "25%", top: "75%" });
  assert.deepEqual(mapPoint(-1, 2), { x: 0, y: 1 });
});

test("only the displayed pin shifts inward to keep the pole in the picture", () => {
  const saved = mapPoint(0.97, 0.08);
  const phone = markerPoint(saved, 320);
  assert.ok(phone.x < saved.x && phone.y * 180 >= 32);
  assert.deepEqual(markerPoint(saved, 1920), { x: 0.97, y: 0.08 });
  assert.deepEqual(saved, { x: 0.97, y: 0.08 });
});

test("treasure trail visits the stops in order, keeping bends within the painting", () => {
  const points = [
    { x: 0.25, y: 0.5 },
    { x: 1, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const [start, ...steps] = routePath(points).split(" Q ");
  assert.equal(start, "M 400 450");
  assert.equal(steps.length, points.length - 1);
  steps.forEach((step, i) => {
    const [cx, cy, x, y] = step.split(" ").map(Number);
    assert.ok(cx >= 0 && cx <= 1600 && cy >= 0 && cy <= 900);
    assert.deepEqual({ x: x / 1600, y: y / 900 }, points[i + 1]);
  });
});
