import assert from "node:assert/strict";
import { test, vi } from "vitest";
import {
  animateLocate,
  findLocateTarget,
  locateDuration,
  locateEase,
  LOCATE_HIGHLIGHT_MS,
  LOCATE_SCROLL_MARGIN,
} from "../src/chatLocate.ts";

function frameRect(top, height = 300, width = 600) {
  return {
    top,
    bottom: top + height,
    left: 0,
    right: width,
    width,
    height,
    x: 0,
    y: top,
  };
}

function setup(t, { start = 0 } = {}) {
  const pane = document.createElement("div");
  pane.tabIndex = 0;
  const tops = [0, 320, 700, 1100, 1500];
  const heights = [300, 340, 360, 320, 200];
  let scrollTop = start;
  Object.defineProperty(pane, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (value) => {
      scrollTop = Math.max(0, Math.min(2400, value));
    },
  });
  const paneRect = frameRect(100, 400);
  pane.getBoundingClientRect = () => paneRect;
  const items = tops.map((top, index) => {
    const item = document.createElement("div");
    item.dataset.slot = "message-scroller-item";
    if (index !== 1) item.dataset.messageId = "m" + index;
    item.getBoundingClientRect = () =>
      frameRect(paneRect.top + top - scrollTop, heights[index], 600);
    pane.append(item);
    return item;
  });
  document.body.append(pane);
  t.onTestFinished(() => pane.remove());

  const frames = new Map();
  let nextFrame = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("requestAnimationFrame", (callback) => {
    const id = ++nextFrame;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id) => frames.delete(id));

  const calls = [];
  const scrollToMessage = vi.fn((id, options) => {
    calls.push([id, options]);
    if (id === "m3") pane.scrollTop = 1100 - LOCATE_SCROLL_MARGIN;
    return true;
  });
  function advance(time) {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(time);
  }
  return { pane, items, frames, calls, scrollToMessage, advance };
}

test("定位缓动随距离增加并限制在可控时长内", () => {
  assert.equal(locateDuration(0), 280);
  assert.ok(locateDuration(1000) > locateDuration(100));
  assert.ok(locateDuration(4000) > locateDuration(1000));
  assert.equal(locateDuration(1_000_000), 850);
  assert.equal(locateEase(0), 0);
  assert.equal(locateEase(0.5), 0.5);
  assert.equal(locateEase(1), 1);
  assert.ok(locateEase(0.25) < 0.25);
  assert.ok(locateEase(0.75) > 0.75);
});

test("定位前按真实高度测量路径并滚到目标，落点短暂高亮", (t) => {
  const { pane, items, frames, calls, scrollToMessage, advance } = setup(t);
  const target = findLocateTarget(pane, "m3");
  assert.equal(target, items[3]);
  assert.equal(findLocateTarget(pane, "missing"), null);

  const cleanup = animateLocate({
    pane,
    target,
    messageId: "m3",
    scrollToMessage,
  });
  // Path to the target is measured; later messages keep their intrinsic size.
  assert.deepEqual(
    items.map((item) => item.style.contentVisibility),
    ["visible", "visible", "visible", "visible", ""],
  );
  assert.deepEqual(calls, [
    [
      "m3",
      {
        align: "start",
        behavior: "instant",
        scrollMargin: LOCATE_SCROLL_MARGIN,
      },
    ],
  ]);
  assert.equal(pane.scrollTop, 0);
  assert.equal(frames.size, 1);

  const duration = locateDuration(1100 - LOCATE_SCROLL_MARGIN);
  advance(0);
  assert.equal(pane.scrollTop, 0);
  advance(duration / 2);
  assert.equal(pane.scrollTop, (1100 - LOCATE_SCROLL_MARGIN) * locateEase(0.5));
  assert.equal(target.hasAttribute("data-located"), false);
  advance(duration);
  assert.equal(pane.scrollTop, 1100 - LOCATE_SCROLL_MARGIN);
  assert.equal(frames.size, 0);
  assert.deepEqual(
    items.map((item) => item.style.contentVisibility),
    ["", "", "", "", ""],
  );
  assert.equal(target.hasAttribute("data-located"), true);

  vi.advanceTimersByTime(LOCATE_HIGHLIGHT_MS + 100);
  assert.equal(target.hasAttribute("data-located"), false);
  cleanup();
});

test("屏外消息实测高度与预估不同，动画首帧仍保持原可见消息的位置", (t) => {
  const { pane, items, scrollToMessage, advance } = setup(t, { start: 700 });
  const anchor = items[2];
  const originalRect = anchor.getBoundingClientRect;
  anchor.getBoundingClientRect = () => {
    const shift = items[0].style.contentVisibility === "visible" ? 200 : 0;
    return frameRect(originalRect().top + shift);
  };
  const top = anchor.getBoundingClientRect().top;
  const cleanup = animateLocate({
    pane,
    target: items[3],
    messageId: "m3",
    scrollToMessage,
  });
  t.onTestFinished(cleanup);
  advance(0);
  assert.equal(anchor.getBoundingClientRect().top, top);
});

test("定位滚动中用户滚动或按键时停止并恢复原布局", (t) => {
  for (const event of ["wheel", "keydown"]) {
    const { pane, items, frames, scrollToMessage, advance } = setup(t);
    const target = items[3];
    animateLocate({ pane, target, messageId: "m3", scrollToMessage });
    const duration = locateDuration(1100 - LOCATE_SCROLL_MARGIN);
    advance(0);
    advance(duration / 2);
    const moved = pane.scrollTop;
    assert.ok(moved > 0);
    if (event === "keydown") window.dispatchEvent(new Event("keydown"));
    else pane.dispatchEvent(new Event("wheel", { bubbles: true }));
    assert.equal(frames.size, 0);
    assert.equal(pane.scrollTop, moved);
    assert.deepEqual(
      items.map((item) => item.style.contentVisibility),
      ["", "", "", "", ""],
    );
    assert.equal(target.hasAttribute("data-located"), false);
  }
});

test("目标已在落点时不滚动，只显示落点高亮，清理时移除", (t) => {
  const { pane, items, frames, scrollToMessage } = setup(t, {
    start: 1100 - LOCATE_SCROLL_MARGIN,
  });
  const target = items[3];
  const cleanup = animateLocate({
    pane,
    target,
    messageId: "m3",
    scrollToMessage,
  });
  assert.equal(frames.size, 0);
  assert.equal(pane.scrollTop, 1100 - LOCATE_SCROLL_MARGIN);
  assert.equal(target.hasAttribute("data-located"), true);
  cleanup();
  assert.equal(target.hasAttribute("data-located"), false);
});
