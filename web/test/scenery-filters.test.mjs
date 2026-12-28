// @vitest-environment node
import { effects } from "../src/life-map/sky.ts";
import { choices } from "../src/life-map/scenery.ts";
import { regionalIds } from "../src/life-map/regions.ts";
import assert from "node:assert/strict";
import { test } from "vitest";
import { filterScenery } from "../src/life-map/sceneryFilters.ts";

test("every asset appears exactly once in its subject and subtype", () => {
  const { visible } = filterScenery({}, new Set());
  const sections = Object.fromEntries(
    visible.map(({ title, groups }) => [
      title,
      Object.fromEntries(groups.map((g) => [g.title, g.ids])),
    ]),
  );
  assert.deepEqual(
    visible.flatMap((s) => s.groups.flatMap((g) => g.ids)).sort(),
    [...choices, ...Object.keys(effects), ...regionalIds].sort(),
  );
  assert.deepEqual(sections.日月星辰, {
    白天: ["sunrise", "sun", "sunset"],
    夜晚: ["moon", "stars", "meteor"],
  });
  assert.deepEqual(sections.天气, {
    云: ["clouds"],
    雨: ["drizzle"],
    晴: ["rainbow"],
    雪: ["flurry"],
    雾: ["mist"],
    极端天气: ["storm", "blizzard", "dust"],
  });
  assert.deepEqual(sections.生灵.鸟类, ["birds"]);
  assert.deepEqual(sections.生灵.昆虫, ["butterfly", "firefly"]);
  assert.deepEqual(sections.人文景物.灯火, ["lantern"]);
});

test("each tab filters its own section and counts only visible switches", () => {
  const disabled = new Set(["stars", "sun"]);
  const initial = filterScenery({}, disabled);
  assert.ok(initial.visible.every((s) => s.active === "all"));
  assert.equal(initial.total, 50);
  assert.equal(initial.enabled, 48);
  const tabs = { 日月星辰: "夜晚", 天气: "极端天气" };
  const result = filterScenery(tabs, disabled);
  assert.deepEqual(result.visible[0].ids, ["moon", "stars", "meteor"]);
  assert.deepEqual(result.visible[1].ids, ["storm", "blizzard", "dust"]);
  assert.equal(result.total, 42);
  assert.equal(result.enabled, 41);
  const clear = filterScenery({ ...tabs, 天气: "all" }, disabled);
  assert.equal(clear.total, 47);
  assert.equal(clear.visible[0].active, "夜晚");
});

test("regional tabs keep the other categories visible and show the selected coverage", () => {
  const result = filterScenery(
    { 地域专属: "江南" },
    new Set(["canal", "cabin"]),
  );
  const local = result.visible.find((s) => s.title === "地域专属");
  assert.deepEqual(local.ids, ["canal", "sampan", "tea"]);
  assert.match(local.coverage, /浙江/);
  assert.equal(result.total, 40);
  assert.equal(result.enabled, 39);
});
