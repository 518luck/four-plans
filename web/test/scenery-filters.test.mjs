import assert from "node:assert/strict";
import test from "node:test";
import {
  allScenery,
  changeFilter,
  filterScenery,
} from "../src/life-map/sceneryFilters.ts";

test("category and season narrow the same list without empty sections", () => {
  const disabled = new Set();
  const all = filterScenery(allScenery, disabled);
  assert.equal(all.total, 50);
  assert.equal(all.enabled, 50);
  const general = changeFilter(allScenery, {
    type: "category",
    value: "general",
  });
  assert.equal(filterScenery(general, disabled).total, 37);
  const winter = changeFilter(general, { type: "season", value: "0" });
  const { visible } = filterScenery(winter, disabled);
  assert.ok(visible.every((section) => section.ids.length > 0));
  const ids = visible.flatMap((section) => section.ids);
  assert.ok(ids.includes("snow") && ids.includes("flurry"));
  assert.ok(
    !ids.includes("green") &&
      !ids.includes("drizzle") &&
      !ids.includes("canal"),
  );
});

test("region selects regional assets, and category changes clear only the region", () => {
  const winter = { category: "general", season: "0", region: "all" };
  const local = changeFilter(winter, { type: "region", value: "江南" });
  assert.deepEqual(local, {
    category: "regional",
    season: "0",
    region: "江南",
  });
  const result = filterScenery(local, new Set(["canal", "snow"]));
  assert.deepEqual(
    result.visible.map((group) => group.title),
    ["江南"],
  );
  assert.equal(result.total, 3);
  assert.equal(result.enabled, 2);
  const regional = changeFilter(local, { type: "region", value: "all" });
  assert.equal(filterScenery(regional, new Set()).total, 13);
  assert.deepEqual(
    changeFilter(local, { type: "category", value: "general" }),
    winter,
  );
});

test("reset restores all results while keeping disabled assets out of the enabled count", () => {
  const disabled = new Set(["canal", "flurry"]);
  const reset = changeFilter(
    { category: "regional", region: "东北", season: "1" },
    { type: "reset" },
  );
  assert.deepEqual(reset, { category: "all", region: "all", season: "all" });
  const { enabled, total } = filterScenery(reset, disabled);
  assert.equal(total, 50);
  assert.equal(enabled, 48);
  assert.deepEqual([...disabled], ["canal", "flurry"]);
});
