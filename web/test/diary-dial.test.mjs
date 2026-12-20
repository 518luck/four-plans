import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { parseHTML } from "linkedom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { diaryDaylight, diaryMoon } from "../src/diary-sky/calendar.ts";
import {
  createGlobeProjection,
  shadeGlobe,
  solarMap,
} from "../src/diary-sky/globeProjection.ts";

test("浅色主题随季节显示晨昏，夜间仍展示完整日面", () => {
  for (const [date, snapshots] of [
    ["2026-06-14", ["04:30", "05:30", "12:00", "19:00", "20:00"]],
    ["2026-12-19", ["05:30", "08:00", "12:00", "16:00", "19:00"]],
  ]) {
    assert.deepEqual(
      snapshots.map((time) =>
        diaryDaylight(Date.parse(`${date}T${time}:00+08:00`)),
      ),
      ["noon", "sunrise", "noon", "sunset", "noon"],
    );
  }
});

test("月面按农历日逐渐盈亏，大小月和闰月初一都回到新月", () => {
  const cycle = [
    "2024-02-10",
    "2024-02-14",
    "2024-02-17",
    "2024-02-21",
    "2024-02-24",
    "2024-02-28",
    "2024-03-03",
    "2024-03-07",
  ].map(diaryMoon);
  assert.deepEqual(
    cycle.map((moon) => moon.slot),
    [0, 1, 2, 3, 4, 5, 6, 7],
  );
  assert.deepEqual(
    cycle.filter((_, i) => i % 2 === 0).map((moon) => moon.fraction),
    [0, 0.25, 0.5, 0.75],
  );
  assert.match(diaryMoon("2025-07-25").label, /闰六月初一 · 新月/);
  for (const [start, length] of [
    ["2024-01-11", 30],
    ["2024-02-10", 29],
    ["2025-07-25", 29],
  ]) {
    let previous = -1;
    for (let i = 0; i <= length; i++) {
      const date = new Date(Date.parse(start) + i * 86400000)
        .toISOString()
        .slice(0, 10);
      const { fraction } = diaryMoon(date);
      if (i === 0 || i === length) assert.equal(fraction, 0, date);
      else assert.ok(fraction > previous && fraction < 1, date);
      previous = fraction;
    }
  }
});

test("浏览器返回中文农历日时也能计算月相", (t) => {
  t.mock.method(Intl.DateTimeFormat.prototype, "formatToParts", () => [
    { type: "month", value: "八月" },
    { type: "day", value: "廿一" },
  ]);
  const moon = diaryMoon("2026-10-01");
  assert.match(moon.label, /八月廿一/);
  assert.equal(moon.fraction, 0.6875);
});

function image(width, height) {
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  };
}

test("月球明暗交界平滑过渡，盈亏时照亮不同的半球", () => {
  const disc = image(101, 101);
  const alpha = (x, y = 0) => disc.data[((50 + y) * 101 + 50 + x) * 4 + 3];
  shadeGlobe(disc, diaryMoon("2028-07-01").fraction);
  const row = Array.from({ length: 61 }, (_, i) => alpha(i - 30));
  assert.ok(new Set(row).size > 15);
  for (let i = 1; i < row.length; i++) {
    assert.ok(Math.abs(row[i] - row[i - 1]) < 18);
  }
  assert.equal(alpha(50, 50), 0);
  assert.ok(alpha(50) > 0 && alpha(50) < alpha(49));

  shadeGlobe(disc, 0.25);
  assert.ok(alpha(-25) > alpha(0) && alpha(0) > alpha(25));
  shadeGlobe(disc, 0.75);
  assert.ok(alpha(-25) < alpha(0) && alpha(0) < alpha(25));
});

test("月球自转依次露出侧面、背面并平滑跨过贴图接缝", () => {
  // 用不同颜色标出经纬线，红色标经度，绿色标纬度。
  const map = image(8, 4);
  for (let i = 0; i < map.width * map.height; i++) {
    map.data[4 * i] = (i % map.width) * 30;
    map.data[4 * i + 1] = Math.floor(i / map.width) * 50;
  }
  const disc = image(5, 5);
  shadeGlobe(disc, 0.5);
  const project = createGlobeProjection(map, disc);
  const center = (2 * disc.width + 2) * 4;
  project(0);
  const first = disc.data.slice();
  assert.equal(first[3], 0);
  assert.equal(first[center + 3], 255);
  assert.equal(first[center], 120);
  for (const [turn, red] of [
    [0.25, 180],
    [3.5 / 8, 105],
    [0.5, 0],
  ]) {
    project(turn);
    assert.equal(disc.data[center], red);
    assert.equal(disc.data[center + 1], first[center + 1]);
  }
  project(1);
  assert.deepEqual(disc.data, first);
  shadeGlobe(disc, 0.25);
  const shadow = () => disc.data.filter((_, i) => i % 4 === 3);
  const before = shadow();
  project(0.25);
  assert.deepEqual(shadow(), before);
});

test("太阳自转时耀斑沿球面移动，高光保留色彩，转满一圈后无缝衔接", () => {
  const photo = image(100, 100);
  for (let y = 0; y < 100; y++) {
    for (let x = 0; x < 100; x++) {
      const bright = Math.hypot(x - 50, y - 50) < 5;
      photo.data.set(
        bright ? [255, 255, 255, 255] : [90, 60, 5, 255],
        (y * 100 + x) * 4,
      );
    }
  }
  const disc = image(101, 101);
  shadeGlobe(disc);
  const project = createGlobeProjection(solarMap(photo, image(256, 128)), disc);
  const pixel = (x) => {
    const i = (50 * 101 + x) * 4;
    return disc.data.slice(i, i + 3);
  };
  project(0);
  const initial = disc.data.slice();
  const [r, g, b] = pixel(50);
  assert.ok(r > g && g > b && g < 230);
  assert.ok(g > pixel(15)[1]);
  project(0.125);
  assert.ok(pixel(15)[1] > pixel(50)[1]);
  project(1);
  assert.deepEqual(disc.data, initial);
});

test("表盘按主题切换日月，月相跟随日盘，星图只跟随月份", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { default: DiaryDateDial } = await vite.ssrLoadModule(
    "/src/DiaryDateDial.tsx",
  );
  let now;
  t.mock.method(Date, "now", () => now);
  function dial(theme, filter, time = "12:00") {
    const today = "2026-12-19";
    now = Date.parse(`${today}T${time}:00+08:00`);
    const { document } = parseHTML(
      renderToStaticMarkup(
        createElement(DiaryDateDial, {
          theme,
          sidebar: null,
          filter,
          today,
          active: false,
        }),
      ),
    );
    return document;
  }
  function render(theme, filter) {
    const document = dial(theme, filter);
    return {
      sky: document.querySelector("[data-sky]").getAttribute("data-sky"),
      selected: Array.from(
        document.querySelectorAll('button[aria-pressed="true"]'),
        (button) => button.getAttribute("aria-label"),
      ),
    };
  }

  const selected = ["2024年2月29日，0 篇", "2024年2月，0 篇"];
  assert.deepEqual(render("light", "2024-02-29"), {
    sky: "day",
    selected,
  });
  assert.deepEqual(render("dark", "2024-02-29"), {
    sky: "night",
    selected,
  });
  assert.deepEqual(render("dark", "2025-06"), {
    sky: "night",
    selected: ["2025年6月，0 篇"],
  });
  assert.deepEqual(render("light", null), { sky: "day", selected: [] });

  await t.test("一次跨过多个月份后，月盘和日盘的数字仍以中央刻度为原点", () => {
    const before = dial("light", "2026-12-18");
    const after = dial("light", "2029-05");
    for (const unit of ["月", "日"]) {
      const angles = (document) =>
        Array.from(
          document.querySelectorAll(
            `[data-ring="${unit}"] button[aria-hidden="false"]`,
          ),
          (button) => parseFloat(button.style.getPropertyValue("--angle")),
        );
      const ticks = angles(after);
      assert.equal(ticks[Math.floor(ticks.length / 2)], 0);
      assert.deepEqual(ticks, angles(before));
    }
  });

  const read = (filter, theme = "dark", time) => {
    const document = dial(theme, filter, time);
    const image = document.querySelector('svg[role="img"]');
    const description = image.getAttribute("aria-describedby");
    return {
      label: image.getAttribute("aria-label"),
      chart: description
        ? document.getElementById(description).textContent.split("、")
        : [],
      surfaces: image.querySelectorAll("canvas").length,
      moonMarker: document
        .querySelector(".diary-hands > g:first-child path")
        ?.getAttribute("d"),
    };
  };
  for (const [time, name] of [
    ["08:00", "日出"],
    ["12:00", "太阳"],
    ["16:00", "日落"],
    ["21:00", "太阳"],
  ]) {
    const day = read("2024-02-10", "light", time);
    assert.equal(day.label, name);
    assert.equal(day.chart.length, 0);
    assert.equal(day.surfaces, 2);
    const night = read("2024-02-10", "dark", time);
    assert.match(night.label, /^月亮，/);
    assert.equal(night.surfaces, 1);
  }
  const start = read("2024-02-10");
  const full = read("2024-02-24");
  assert.match(start.label, /正月初一 · 新月/);
  assert.match(full.label, /正月十五 · 满月/);
  assert.equal(start.surfaces, 1);
  assert.equal(full.surfaces, 1);
  assert.notEqual(start.moonMarker, full.moonMarker);
  assert.equal(start.chart.length, 4);
  assert.deepEqual(start.chart, full.chart);
  assert.deepEqual(start.chart, read("2024-02-29").chart);
  assert.notDeepEqual(start.chart, read("2024-03-01").chart);
  assert.deepEqual(read("2024-03"), read("2024-03-01"));
  assert.deepEqual(read("2024-12").chart, read("2025-12").chart);
  const charts = Array.from(
    { length: 12 },
    (_, i) => read("2024-" + String(i + 1).padStart(2, "0")).chart,
  );
  assert.equal(new Set(charts.flat()).size, 12);
  for (const [i, chart] of charts.entries()) {
    assert.deepEqual(chart.slice(1), charts[(i + 1) % 12].slice(0, 3));
  }
});
