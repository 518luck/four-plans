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

  // linkedom 没有画布、媒体查询和视口交叉观察器。用最小替身记录月面的
  // ImageData，检查月相变化确实重绘了阴影，而不是只检查读屏文本。
  const { window } = parseHTML(
    "<html><body><div id='root'></div></body></html>",
  );
  const { document } = window;
  const media = {
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  };
  window.matchMedia = (query) =>
    query.includes("prefers-reduced-motion")
      ? media
      : { ...media, matches: true };
  window.setTimeout = (...args) => globalThis.setTimeout(...args);
  window.clearTimeout = (...args) => globalThis.clearTimeout(...args);
  window.requestAnimationFrame = (callback) =>
    globalThis.setTimeout(() => callback(performance.now()), 16);
  window.cancelAnimationFrame = globalThis.clearTimeout;
  window.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  class FakeImage {
    set src(_) {}
  }

  const contexts = new WeakMap();
  function contextFor(canvas) {
    if (contexts.has(canvas)) return contexts.get(canvas);
    let disc;
    const context = {
      createImageData(width = 160, height = 160) {
        disc = {
          width,
          height,
          data: new Uint8ClampedArray(width * height * 4),
        };
        return disc;
      },
      putImageData() {
        context.puts++;
      },
      puts: 0,
      get disc() {
        return disc;
      },
    };
    contexts.set(canvas, context);
    return context;
  }
  window.HTMLCanvasElement.prototype.getContext = function () {
    return contextFor(this);
  };
  const query = window.HTMLElement.prototype.querySelector;
  window.HTMLElement.prototype.querySelector = function (selector) {
    // linkedom 的 CSS 引擎不支持 :focus，表盘只用来把焦点还给刻度按钮。
    if (selector.includes(":focus")) return null;
    return query.call(this, selector);
  };

  Object.assign(globalThis, {
    window,
    document,
    HTMLElement: window.HTMLElement,
    HTMLCanvasElement: window.HTMLCanvasElement,
    Element: window.Element,
    Node: window.Node,
    Event: window.Event,
    Image: FakeImage,
    IntersectionObserver: window.IntersectionObserver,
    matchMedia: window.matchMedia,
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  const root = createRoot(document.getElementById("root"));
  t.after(async () => {
    await act(() => root.unmount());
    for (const name of [
      "window",
      "document",
      "HTMLElement",
      "HTMLCanvasElement",
      "Element",
      "Node",
      "Event",
      "Image",
      "IntersectionObserver",
      "matchMedia",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "IS_REACT_ACT_ENVIRONMENT",
    ])
      delete globalThis[name];
  });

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

  const sky = () => document.querySelector(".diary-sky");
  const label = () => sky().getAttribute("aria-label");
  const dayRing = document.querySelector('[data-ring="日"]');
  const context = document.querySelector(".diary-sky canvas").getContext("2d");
  const alpha = () =>
    context.disc.data.reduce(
      (sum, value, index) => (index % 4 === 3 ? sum + value : sum),
      0,
    );
  assert.match(label(), /农历十一月十五 · 满月/);
  const before = alpha();
  assert.ok(before > 0);

  // 开启“减少动态效果”后每次滚轮立即更新预览，但提交仍要等停止输入
  // 95 毫秒。用模拟计时器把这段时间停在提交之前，复现滑动中的画面。
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await act(async () => {
    for (let i = 0; i < 16; i++) {
      const event = new window.Event("wheel");
      Object.assign(event, { deltaY: 100, deltaMode: 0, ctrlKey: false });
      dayRing.dispatchEvent(event);
    }
  });

  assert.deepEqual(commits, []);
  assert.match(label(), /腊月初一 · 新月，1 月星图/);
  assert.match(
    document
      .querySelector('[data-ring="日"] button[aria-pressed="true"]')
      .getAttribute("aria-label"),
    /^2027年1月8日/,
  );
  assert.ok(context.puts > 0);
  assert.notEqual(alpha(), before);

  await act(async () => t.mock.timers.tick(95));
  assert.deepEqual(commits, ["2027-01-08"]);
  assert.match(label(), /腊月初一 · 新月，1 月星图/);

  // 从初一往回滚不到半格，读数仍是初一，月影应逐帧变亮且不绕过满月。
  media.matches = false;
  let frame;
  globalThis.requestAnimationFrame = (callback) => {
    frame = callback;
    return 1;
  };
  const newMoon = alpha();
  async function scroll(ring, deltaY) {
    const event = new window.Event("wheel");
    Object.assign(event, { deltaY, deltaMode: 0 });
    await act(() => {
      ring.dispatchEvent(event);
    });
    return performance.now();
  }
  const now = await scroll(dayRing, -45);
  await act(() => frame(now + 20));
  const first = alpha();
  await act(() => frame(now + 50));
  assert.ok(newMoon < first && first < alpha());
  assert.ok(alpha() < before / 2);
  assert.match(label(), /腊月初一 · 新月/);
  assert.ok(document.querySelector(".diary-hands > g:first-child path"));
  await act(async () => t.mock.timers.tick(95));
  await act(() => frame(now + 600));
  await act(() => frame(now + 620));
  assert.equal(alpha(), newMoon);
  assert.deepEqual(commits, ["2027-01-08"]);

  // 从 1 月 8 日拨到 2 月，越过半格后也不能改为从 1 月 1 日开始过渡。
  const start = await scroll(document.querySelector('[data-ring="月"]'), 100);
  await act(() => frame(start + 30));
  const january = alpha();
  await act(() => frame(start + 55));
  const february = alpha();
  assert.match(label(), /2 月星图/);
  assert.deepEqual(commits, ["2027-01-08"]);
  await act(async () => t.mock.timers.tick(95));
  await act(() => frame(start + 600));
  await act(() => frame(start + 620));
  assert.ok(newMoon < january && january < february && february < alpha());
  assert.deepEqual(commits, ["2027-01-08", "2027-02"]);
});
