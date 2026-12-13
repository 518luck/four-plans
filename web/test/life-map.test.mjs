import assert from "node:assert/strict";
import test from "node:test";
import {
  mapPoint,
  dayNumber,
  byDate,
  zoomAt,
  visibleStops,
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

test("the drawing window keeps both connecting flags and only the visible group of same-day stops", () => {
  const flags = [
    "2025-01-01",
    "2026-04-10",
    "2026-05-01",
    "2026-05-01",
    "2026-05-31",
    "2026-08-01",
    "2027-01-01",
  ].map((targetOn, id) => ({ targetOn, id }));
  const ids = (date, span) =>
    visibleStops(flags, dayNumber(date), span).map((f) => f.id);
  assert.deepEqual(ids("2026-05-01", 30), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids("2026-06-01", 30), [4, 5]);
  assert.deepEqual(ids("2024-05-01", 30), [0]);
  assert.deepEqual(ids("2028-01-01", 30), [6]);
});

import { scenes, routeNodes, routeScene } from "../src/life-map/templates.ts";

test("each mountain template keeps both flag anchors and a distinct trail", () => {
  const shapes = new Set();
  for (const scene of Object.values(scenes)) {
    const nodes = routeNodes(scene, 20, 180, 320, 220, 400);
    assert.deepEqual(nodes[0], [20, 180]);
    assert.deepEqual(nodes.at(-1), [320, 220]);
    shapes.add(JSON.stringify(nodes));
    assert.deepEqual(routeNodes(scene, 20, 180, 20, 300, 400), [
      [20, 180],
      [20, 300],
    ]);
    assert.ok(scene.peaks.some(([, , h]) => h < 0));
  }
  assert.equal(shapes.size, 6);
});
test("automatic selection fits short and steep sections independently of panning", () => {
  assert.equal(routeScene(80, 0.3, 1), scenes.rolling);
  const scene = routeScene(300, -0.35, 1);
  assert.equal(scene, scenes.climb);
  const at = (x) =>
    routeNodes(scene, x, 280, x + 300, 140, 400).map(([u, y]) => [
      Math.round(u - x),
      y,
    ]);
  assert.deepEqual(at(-156), at(260));
});

import { layoutStamps } from "../src/life-map/scenery.ts";
test("flag scenery follows the flag, landscape pieces stay on the timeline", () => {
  const day = dayNumber("2026-12-14");
  const stamps = [
    { flag: 2, piece: "ring", size: 1 },
    { day: day + 0.5, y: 0.3, piece: "forest", size: 1 },
  ];
  const flags = [{ id: 2, targetOn: "2026-12-18", y: 0.6 }];
  const items = layoutStamps(stamps, flags, day, 30, 400);
  assert.deepEqual(
    items.map((i) => [i.x, i.y]),
    [
      [120, 240],
      [15, 120],
    ],
  );
  flags[0].targetOn = "2026-12-19";
  assert.deepEqual(
    layoutStamps(stamps, flags, day + 1, 20, 400).map((i) => i.x),
    [80, -10],
  );
  assert.deepEqual(
    layoutStamps(stamps, [], day, 20, 400).map((i) => i.piece),
    ["forest"],
  );
});

import { choices } from "../src/life-map/scenery.ts";
import {
  artwork,
  defaultSeason,
  placeStamp,
} from "../src/life-map/sceneryArt.ts";

test("every scenery piece has usable vector layers for every season and theme", () => {
  assert.equal(choices.length, 18);
  for (const id of choices)
    for (const dark of [true, false])
      for (const season of [0, 1, 2, 3]) {
        const { rock, layers } = artwork(id, season, dark);
        assert.match(rock, /^#[0-9a-f]{6}$/);
        assert.ok(layers.length > 0);
        for (const layer of layers) {
          assert.match(layer.d, /^M/);
          assert.ok(layer.opacity > 0 && layer.opacity <= 1);
          assert.ok(layer.fill);
        }
      }
  assert.deepEqual(
    ["blossom", "green", "maple", "snow", "grove"].map(defaultSeason),
    [1, 2, 3, 0, -1],
  );
});
test("switch seasons at one flag without disturbing its trees or other anchors", () => {
  const first = { flag: 1, piece: "maple", size: 1.5, season: 3 };
  const tree = { flag: 1, piece: "forest", size: 1 };
  const other = { ...first, flag: 2 };
  const free = { day: 20400, y: 0.6, piece: "snow", size: 1 };
  const before = [first, tree, other, free];
  const winter = { flag: 1, piece: "snow", size: 2.2, season: 0 };
  const after = placeStamp(before, winter);
  assert.deepEqual(after, [winter, tree, other, free]);
  assert.equal(before[0], first);
  assert.deepEqual(placeStamp(after, { ...winter, season: 1 })[0].season, 1);
  assert.equal(placeStamp(after, { ...free, y: 0.4 }).length, 5);
});

import { updateScenery } from "../src/life-map/sceneryEdit.ts";
test("a stale tab adds to the latest layout and cannot undo or erase another tab's work", () => {
  const tower = { piece: "pagoda", day: 5, y: 0.6, size: 1 };
  const forest = { ...tower, piece: "forest", day: 8 };
  const latest = JSON.stringify([tower]);
  const saved = updateScenery([], [], latest, { type: "place", stamp: forest });
  assert.deepEqual(saved.stamps, [tower, forest]);
  assert.deepEqual(
    updateScenery(saved.stamps, saved.history, JSON.stringify(saved.stamps), {
      type: "undo",
    }).stamps,
    [tower],
  );
  for (const edit of [{ type: "erase", index: 0 }, { type: "undo" }]) {
    assert.deepEqual(updateScenery([forest], [[]], latest, edit), {
      stamps: [tower],
      history: [],
      conflict: true,
    });
  }
});
