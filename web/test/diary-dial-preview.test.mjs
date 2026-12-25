import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

test("连续拨动表盘时，月球明暗和星图跟随预览日期，不等提交", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { default: DiaryDateDial } = await vite.ssrLoadModule(
    "/src/DiaryDateDial.tsx",
  );

  const { window } = parseHTML(
    "<html><body><div id='root'></div></body></html>",
  );
  const { document } = window;
  const root = createRoot(document.getElementById("root"));
  t.after(async () => {
    await act(() => root.unmount());
  });

  // linkedom 的 window 会把赋值转发到 globalThis。卸载后恢复原属性，
  // 包括原本从原型继承的方法。定时器直接交给 node:test 管理。
  function stub(target, key, value) {
    const original = Object.getOwnPropertyDescriptor(target, key);
    t.after(() => {
      if (original) Object.defineProperty(target, key, original);
      else delete target[key];
    });
    target[key] = value;
  }
  stub(globalThis, "window", window);
  stub(globalThis, "document", document);
  stub(globalThis, "Element", window.Element);
  stub(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  stub(globalThis, "Image", window.Image);
  stub(globalThis, "cancelAnimationFrame", () => {});
  stub(globalThis, "matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  stub(
    globalThis,
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const { querySelector } = window.HTMLElement.prototype;
  stub(window.HTMLElement.prototype, "querySelector", function (selector) {
    // linkedom 不支持 :focus，滚轮操作时没有聚焦的刻度。
    if (selector.includes(":focus")) return null;
    return querySelector.call(this, selector);
  });

  // 夜间只有一张月面。记录写入画布那一刻的明暗，避免读到后来改过的缓冲区。
  let disc;
  let painted;
  const alpha = (image) =>
    image.data.reduce(
      (sum, value, index) => (index % 4 === 3 ? sum + value : sum),
      0,
    );
  const context = {
    createImageData(width = 160, height = 160) {
      disc = { width, height, data: new Uint8ClampedArray(width * height * 4) };
      return disc;
    },
    putImageData(image) {
      painted = alpha(image);
    },
  };
  stub(window.HTMLCanvasElement.prototype, "getContext", () => context);

  const commits = [];
  function Harness() {
    const [filter, setFilter] = useState("2026-12-23");
    return createElement(DiaryDateDial, {
      theme: "dark",
      sidebar: null,
      filter,
      today: "2026-12-25",
      active: false,
      onSelect: (date) => {
        commits.push(date);
        setFilter(date);
      },
    });
  }
  await act(() => root.render(createElement(Harness)));

  const label = () =>
    document.querySelector(".diary-sky").getAttribute("aria-label");
  // 取四组可见星群的连线，去掉两端为滑入预留的星群。
  const chart = () =>
    Array.from(
      document.querySelectorAll(
        ".diary-star-group > g:last-child > path:first-child",
      ),
      (path) => path.getAttribute("d"),
    ).slice(1, -1);
  const dayRing = document.querySelector('[data-ring="日"]');
  async function scrollDays(days) {
    await act(async () => {
      for (let i = 0; i < days; i++) {
        const event = new window.Event("wheel");
        Object.assign(event, { deltaY: 100, deltaMode: 0, ctrlKey: false });
        dayRing.dispatchEvent(event);
      }
    });
  }

  assert.match(label(), /农历十一月十五 · 满月/);
  const full = alpha(disc);
  const december = chart();
  assert.equal(december.length, 4);

  // 减少动态效果时滚轮立即更新预览，每次输入都重新等 95 毫秒才提交。
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await scrollDays(8);
  await act(async () => t.mock.timers.tick(94));
  assert.deepEqual(commits, []);
  assert.match(label(), /下弦月，12 月星图/);
  assert.deepEqual(chart(), december);
  const quarter = painted;
  assert.ok(quarter > 0 && quarter < full);

  await scrollDays(8);
  await act(async () => t.mock.timers.tick(94));
  assert.deepEqual(commits, []);
  assert.match(label(), /腊月初一 · 新月，1 月星图/);
  const january = chart();
  assert.equal(january.length, 4);
  assert.deepEqual(january.slice(0, 3), december.slice(1));
  assert.ok(!december.includes(january[3]));
  assert.ok(painted > 0 && painted < quarter);
  assert.match(
    document
      .querySelector('[data-ring="日"] button[aria-pressed="true"]')
      .getAttribute("aria-label"),
    /^2027年1月8日/,
  );
  await act(async () => t.mock.timers.tick(1));
  assert.deepEqual(commits, ["2027-01-08"]);
  assert.match(label(), /腊月初一 · 新月，1 月星图/);
});
