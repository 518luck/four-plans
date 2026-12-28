// @vitest-environment node
import { albumRidges } from "../src/life-map/albumArt.ts";
import { skyScene } from "../src/life-map/paintSky.ts";
import assert from "node:assert/strict";
import { test } from "vitest";
import { skyClock } from "../src/skyClock.ts";
import {
  weather,
  activeEffects,
  effects,
  inSeason,
} from "../src/life-map/sky.ts";
import {
  dayNumber,
  quarterOf,
  quarterStart,
} from "../src/life-map/geometry.ts";

const clock = (month, time) =>
  skyClock(Date.parse(`2026-${month}-14T${time}:00+08:00`));
test("daylight follows Beijing time, with earlier summer mornings and later summer evenings", () => {
  assert.equal(clock("06", "05:30").night, false);
  assert.equal(clock("12", "05:30").night, true);
  assert.equal(clock("06", "19:00").night, false);
  assert.equal(clock("12", "19:00").night, true);
  assert.ok(clock("12", "07:35").glow > 0.9);
  assert.equal(clock("12", "07:35").twilight, "sunrise");
  assert.equal(clock("12", "16:55").twilight, "sunset");
  assert.ok(clock("12", "16:55").glow > 0.9);
  assert.equal(clock("06", "12:00").glow, 0);
  assert.ok(clock("06", "12:00").progress < clock("06", "18:00").progress);
  assert.ok(
    Math.abs(clock("06", "23:59").progress - clock("06", "00:00").progress) <
      0.01,
  );
});
test("weather and terrain agree across December and leap day", () => {
  const q = quarterOf(dayNumber("2027-12-01"));
  assert.equal(quarterOf(dayNumber("2028-02-29")), q);
  assert.equal(quarterStart(q + 1), dayNumber("2028-03-01"));
  assert.equal(quarterStart(q), dayNumber("2027-12-01"));
});
test("all simulated weather is seasonal, repeatable and individually switchable", () => {
  const seen = new Set();
  for (let k = 0; k < 4; k++) {
    for (let slot = 0; slot < 256; slot++) {
      const q = 8108 + k;
      const event = weather(k, q, slot);
      if (event) assert.ok(inSeason(event, k));
      for (const night of [true, false]) {
        const time = { night, slot };
        const ids = activeEffects(k, q, time, new Set());
        assert.deepEqual(ids, activeEffects(k, q, time, new Set()));
        for (const id of ids) {
          seen.add(id);
          assert.ok(inSeason(id, k));
          if (["stars", "meteor", "lantern", "firefly"].includes(id))
            assert.ok(night);
          if (["rainbow", "birds", "butterfly"].includes(id)) assert.ok(!night);
        }
        assert.deepEqual(
          activeEffects(k, q, time, new Set(Object.keys(effects))),
          [],
        );
        if (event)
          assert.ok(
            !activeEffects(k, q, time, new Set([event])).includes(event),
          );
      }
    }
  }
  assert.deepEqual(
    [...seen].sort(),
    Object.keys(effects)
      .filter((e) => !["sun", "sunrise", "sunset", "moon"].includes(e))
      .sort(),
  );
});

test("only animations in the visible season keep the sky running", () => {
  const day = Date.parse("2026-12-14T12:00+08:00");
  const disabled = new Set(
    Object.keys(effects).filter((id) => !["sun", "moon", "stars"].includes(id)),
  );
  const start = dayNumber("2026-12-14");
  assert.equal(skyScene(920, start, 30, day, disabled).animated, false);
  assert.equal(
    skyScene(920, start, 30, day + 36000000, disabled).animated,
    true,
  );
  disabled.add("stars");
  assert.equal(
    skyScene(920, start, 30, day + 36000000, disabled).animated,
    false,
  );
});

test("album landscapes vary by subject and stay fixed when a tab reopens", () => {
  const morning = albumRidges("sunrise", 5);
  const evening = albumRidges("sunset", 5);
  assert.notDeepEqual(evening, morning);
  assert.deepEqual(albumRidges("sunrise", 5), morning);
});
