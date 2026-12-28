// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import { festivalEffects, festivalScenes } from "../../shared/contracts.ts";
import { festivalDates, festivalsOn } from "../src/life-map/festivals.ts";
import { dayNumber, isoDate } from "../src/life-map/geometry.ts";
import { layoutScenery } from "../src/life-map/layoutScenery.ts";
import { skyScene } from "../src/life-map/paintSky.ts";
import { pieces } from "../src/life-map/scenery.ts";
import { regionalPieces } from "../src/life-map/regions.ts";
import { effects } from "../src/life-map/sky.ts";

const event = {
  id: 1,
  date: "2024-02-29",
  name: "湖上灯会",
  yearly: true,
  scene: "sampan",
  effect: "lantern",
  version: 1,
};

test("festival scenery and effects come from the same library as the map", () => {
  for (const id of festivalScenes) assert.ok(pieces[id] || regionalPieces[id]);
  for (const id of festivalEffects) assert.ok(effects[id]);
});

test("the calendar and scroll agree across years, repeated dates and leap days", () => {
  const one = { ...event, id: 2, yearly: false, date: "2028-02-29" };
  const festivals = [event, one, { ...event, id: 3, date: "2027-12-31" }];
  const start = dayNumber("2027-12-30"),
    end = dayNumber("2029-03-01");
  const dates = festivalDates(festivals, start, end);
  assert.deepEqual(
    dates.map(({ day }) => isoDate(day)),
    ["2027-12-31", "2028-02-29", "2028-02-29", "2028-12-31"],
  );
  assert.deepEqual(festivalsOn(festivals, "2020-02-29"), []);
  assert.deepEqual(festivalsOn(festivals, "2032-02-29"), [event]);
  for (let day = start; day <= end; day++) {
    assert.deepEqual(
      festivalsOn(festivals, isoDate(day)),
      dates.filter((d) => d.day === day).map((d) => d.festival),
    );
  }
});

test("festival art stays on the selected day, avoids the road and respects both switches", () => {
  const day = dayNumber("2028-02-29");
  const dates = festivalDates([event], day - 10, day + 20);
  const scenery = (disabled) =>
    layoutScenery(
      day - 10,
      30,
      24,
      400,
      [],
      disabled,
      () => [130, 200],
      [],
      dates,
    ).find((s) => s.piece === event.scene);
  const scene = scenery(new Set());
  assert.equal(scene.x, 240);
  assert.ok(scene.y - scene.scale * 55 > 200);
  assert.equal(scenery(new Set(["sampan"])), undefined);
  const sky = (left, disabled) =>
    skyScene(720, left, 30, Date.parse("2028-02-29T12:00:00+08:00"), disabled, [
      event,
    ]).accents;
  const [accent] = sky(day - 10, new Set());
  assert.equal(accent.id, "lantern");
  assert.equal(accent.x + accent.width / 2, 240);
  assert.equal(sky(day - 9, new Set())[0].x, accent.x - 24);
  assert.deepEqual(sky(day - 10, new Set(["lantern"])), []);
  assert.deepEqual(sky(day + 30, new Set()), []);
});
