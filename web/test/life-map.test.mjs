// @vitest-environment node
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import {
  mapPoint,
  bufferLeft,
  dayNumber,
  byDate,
  flagsByDay,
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
test("the calendar and footprints use target dates, preserving every flag on the same day", () => {
  const flags = [
    { id: 1, targetOn: "2026-12-31", completedOn: "2027-01-01" },
    { id: 2, targetOn: "2026-12-31", completedOn: null },
    { id: 3, targetOn: "2027-01-01", completedOn: null },
  ];
  const days = flagsByDay(flags);
  assert.deepEqual(days.get("2026-12-31"), flags.slice(0, 2));
  assert.deepEqual(days.get("2027-01-01"), [flags[2]]);
  assert.equal(days.has("2027-01-02"), false);
  assert.equal(flagsByDay([]).size, 0);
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

import {
  regionalIds,
  regionalPieces,
  regionalStays,
  regionFor,
  isRegional,
} from "../src/life-map/regions.ts";
import { choices } from "../src/life-map/scenery.ts";
import { artwork, defaultSeason } from "../src/life-map/sceneryArt.ts";

test("every scenery piece has usable vector layers for every season and theme", () => {
  assert.equal(choices.length, 18);
  for (const id of [...choices, ...regionalIds])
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

import { layoutScenery, season } from "../src/life-map/layoutScenery.ts";
import { seasonal, roads } from "../src/life-map/scenery.ts";
const winter = dayNumber("2027-12-01");
const arrange = (
  left,
  span,
  width,
  disabled = [],
  flags = [],
  bounds = () => [400, 0],
) =>
  layoutScenery(
    left,
    span,
    width / span,
    400,
    flags,
    new Set(disabled),
    bounds,
  );

test("automatic scenery tracks all four seasons even without flags", () => {
  for (const width of [340, 1024]) {
    const items = arrange(winter, 366, width).filter(
      (s) => s.x >= 0 && s.x < width,
    );
    assert.deepEqual(
      [
        ...new Set(
          items.filter((s) => seasonal.includes(s.piece)).map((s) => s.piece),
        ),
      ],
      seasonal,
    );
    assert.ok(items.every((s) => !roads.includes(s.piece)));
    for (const item of items)
      if (seasonal.includes(item.piece))
        assert.equal(item.piece, seasonal[season(item.day)]);
  }
  assert.equal(season(dayNumber("2028-02-29")), 0);
  assert.equal(season(dayNumber("2028-03-01")), 1);
});
test("disabled assets never appear, and a single enabled trail follows the flag", () => {
  const flags = [{ d: winter + 5, y: 0.6 }];
  assert.deepEqual(arrange(winter, 30, 900, choices, flags), []);
  for (const id of choices) {
    const left = seasonal.includes(id)
      ? winter + seasonal.indexOf(id) * 91
      : winter;
    const items = arrange(
      left,
      30,
      900,
      choices.filter((p) => p !== id),
      flags,
    );
    assert.ok(items.length > 0, id);
    assert.ok(items.every((i) => i.piece === id));
    if (roads.includes(id))
      assert.deepEqual([items[0].x, items[0].y], [150, 240]);
  }
});
test("panning preserves dates and layout, peaks clear the road", () => {
  const view = (left) =>
    arrange(left, 60, 1200, [], [], () => [210, 260])
      .filter((s) => s.day >= winter + 12 && s.day < winter + 55)
      .map(({ x, ...rest }) => rest);
  assert.ok(view(winter).length > 2);
  assert.deepEqual(view(winter), view(winter + 10));
  for (const item of view(winter))
    assert.ok(item.y < 210 || item.y - item.scale * 55 > 260);
});

test("the two-screen buffer leads long pans without repainting on small reversals", () => {
  for (const width of [371, 1100]) {
    let left = bufferLeft(0, width),
      paints = 0;
    for (let i = 0; i <= 300; i++) {
      const x = (i * width) / 100;
      const next = bufferLeft(x, width, left);
      if (next !== left) {
        paints++;
        assert.equal(bufferLeft(x - width * 0.06, width, next), next);
      }
      left = next;
      assert.ok(left <= x && left + 2 * width >= x + width);
    }
    assert.ok(paints <= 4);
    for (const x of [-5000, 2100, -1000, 0]) {
      left = bufferLeft(x, width, left);
      assert.ok(left < x && left + 2 * width > x + width);
    }
  }
});

import { placeTimeline } from "../src/life-map/placeTimeline.ts";

test("a one-day trip gets a separate label without stretching its date range", () => {
  const start = dayNumber("2024-02-20");
  const home = { startOn: "2019-01-01", endOn: null };
  const trip = { startOn: "2024-02-29", endOn: "2024-02-29" };
  const [stay, visit] = placeTimeline([trip, home], start, 30, 300);
  assert.equal(stay.row, 0);
  assert.equal(stay.width, 300);
  assert.equal(visit.row, 1);
  assert.equal(visit.x + visit.from, 85);
  assert.equal(visit.x + visit.to, 95);
  assert.ok(visit.width > 10);
  assert.deepEqual(placeTimeline([trip], start + 10, 30, 300), []);
  assert.equal(placeTimeline([trip], start, 30, 600)[0].x, 170);
});
test("place labels stay inside the screen and reuse rows after a gap", () => {
  const places = ["2024-03-01", "2024-02-01"].map((date) => ({
    startOn: date,
    endOn: date,
  }));
  const segments = placeTimeline(places, dayNumber("2024-02-01"), 30, 390);
  assert.deepEqual(
    segments.map((s) => s.row),
    [0, 0],
  );
  assert.equal(segments[0].x, 0);
  assert.equal(segments[1].x + segments[1].width, 390);
  assert.equal(segments[1].x + segments[1].to, 383.5);
});

import { locatePlace } from "../src/life-map/locateCity.ts";

test("district lookup sends only the city code and respects the accuracy radius", async (t) => {
  const coords = { longitude: 120.15, latitude: 30.26, accuracy: 15 };
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url, options) => {
      assert.equal(options.referrerPolicy, "no-referrer");
      return Response.json({
        features: [
          {
            properties: { adcode: 330106, level: "district" },
            geometry: {
              type: "MultiPolygon",
              coordinates: [
                [
                  [
                    [120.154, 30.257],
                    [120.155, 30.257],
                    [120.155, 30.258],
                    [120.154, 30.258],
                    [120.154, 30.257],
                  ],
                ],
              ],
            },
          },
        ],
      });
    });
  assert.deepEqual(await locatePlace(coords), {
    name: "浙江省 · 杭州市 · 西湖区",
    level: "区县",
  });
  assert.equal(
    fetch.mock.calls[0][0],
    "https://geo.datav.aliyun.com/areas_v3/bound/330100_full.json",
  );
  assert.deepEqual(await locatePlace({ ...coords, accuracy: 500 }), {
    name: "浙江省 · 杭州市",
    level: "城市",
  });
});

test("unavailable district data leaves an offline city match, with no lookup outside coverage", async (t) => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    throw new Error("offline");
  });
  const locate = (longitude, latitude) =>
    locatePlace({ longitude, latitude, accuracy: 20 });
  assert.equal((await locate(113.93, 22.52)).name, "广东省 · 深圳市");
  assert.equal((await locate(116.4, 39.91)).name, "北京市");
  assert.equal(await locate(0, 0), undefined);
  assert.equal(fetch.mock.calls.length, 2);
  assert.match(fetch.mock.calls[1][0], /110000_full.json$/);
});

test("regional filters cover every piece once and recognize saved and typed place names", () => {
  assert.deepEqual([...regionalIds].sort(), Object.keys(regionalPieces).sort());
  for (const [name, region] of [
    ["浙江省 · 杭州市 · 余杭区", "江南"],
    ["江苏省 · 苏州市", "江南"],
    ["深圳", "岭南"],
    ["成都市", "川蜀"],
    ["云南省 · 大理白族自治州", "云贵"],
    ["敦煌", "西北"],
    ["哈尔滨市", "东北"],
    ["北京市", undefined],
  ])
    assert.equal(regionFor(name)?.title, region);
});
const homePlace = {
  id: 1,
  name: "浙江省 · 杭州市 · 余杭区",
  kind: "常住",
  startOn: "2026-12-14",
  endOn: null,
};
const excursion = {
  id: 2,
  name: "大理古城",
  kind: "旅行",
  startOn: "2026-12-20",
  endOn: "2026-12-20",
};
const startDay = dayNumber(homePlace.startOn);
function landmarks(places, disabled = [], left = startDay) {
  return layoutScenery(
    left,
    90,
    10,
    400,
    [],
    new Set(disabled),
    () => [400, 0],
    places,
  ).filter((s) => isRegional(s.piece));
}
test("a one-day trip interrupts and then restores local scenery without flags", () => {
  const places = [homePlace, excursion];
  assert.deepEqual(
    regionalStays(places).map((s) => [
      s.start - startDay,
      s.end - startDay,
      s.region.title,
    ]),
    [
      [0, 6, "江南"],
      [6, 7, "云贵"],
      [7, Infinity, "江南"],
    ],
  );
  const items = landmarks(places);
  assert.ok(
    items.some((s) => s.day === startDay + 6 && s.piece === "terraces"),
  );
  assert.ok(items.some((s) => s.day > startDay + 6 && s.piece === "sampan"));
  assert.ok(items.every((s) => s.day >= startDay));
  assert.deepEqual(landmarks([{ ...homePlace, name: "未匹配" }]), []);
  assert.deepEqual(landmarks(places, regionalIds), []);
  assert.ok(
    landmarks([homePlace], ["canal", "tea"]).every((s) => s.piece === "sampan"),
  );
});
test("regional scenery remains anchored when a scroll buffer refills", () => {
  const before = landmarks([homePlace]);
  const after = landmarks([homePlace], [], startDay + 4);
  assert.deepEqual(
    before.map((s) => [s.day, s.piece, s.x - 40]),
    after
      .filter((s) => s.day <= before.at(-1).day)
      .map((s) => [s.day, s.piece, s.x]),
  );
});

test("区县接口被限流时保留失败正文和请求编号，隐藏个人位置和请求凭证", async (t) => {
  const { logger } = await import("../../shared/logger.ts");
  const warnings = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => warnings.push(entry));
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json(
      {
        error: {
          message: "District lookup rate exceeded",
          token: "private-token",
        },
        request_id: "geo-429",
        latitude: 30.26,
      },
      { status: 429 },
    ),
  );
  const place = await locatePlace({
    longitude: 120.15,
    latitude: 30.26,
    accuracy: 15,
  });
  assert.equal(place.level, "城市");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].upstreamStatus, 429);
  assert.equal(warnings[0].upstreamRequestId, "geo-429");
  assert.equal(
    JSON.parse(warnings[0].upstreamBody).error.message,
    "District lookup rate exceeded",
  );
  assert.doesNotMatch(JSON.stringify(warnings), /private-token|30\.26/);
});
