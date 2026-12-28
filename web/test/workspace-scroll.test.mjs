import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { trackWorkspaceScroll } from "../src/workspaceScroll.ts";

function workspace(t) {
  document.body.innerHTML =
    '<main><div class="workspace-content"></div></main>';
  const main = document.querySelector("main");
  const observers = new Set();
  let navigation = "navigate";
  sessionStorage.clear();
  vi.spyOn(performance, "getEntriesByType").mockImplementation(() => [
    { type: navigation },
  ]);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback) {
        this.observe = () => observers.add(callback);
        this.disconnect = () => observers.delete(callback);
      }
    },
  );
  let cleanup;
  t.onTestFinished(() => {
    cleanup?.();
    sessionStorage.clear();
    document.body.innerHTML = "";
  });

  function area(el) {
    el.scrollTop = el.scrollLeft = 0;
    el.maxTop = 0;
    el.scrollTo = ({ top, left }) => {
      el.scrollTop = Math.min(top, el.maxTop);
      el.scrollLeft = left;
    };
    return el;
  }
  return {
    main: area(main),
    page: area(document.documentElement),
    list(name) {
      const el = area(document.createElement("div"));
      el.dataset.scrollArea = name;
      main.firstChild.append(el);
      return el;
    },
    open(view, type = "reload", user = "test") {
      cleanup?.();
      navigation = type;
      cleanup = trackWorkspaceScroll(main, user, view);
    },
    resize() {
      for (const callback of observers) callback();
    },
  };
}

test("刷新后等主内容变长和计划格挂载，恢复一次后不干扰后续滚动", async (t) => {
  const { main, list, open, resize } = workspace(t);
  open("board", "navigate");
  main.scrollTop = 430;
  const old = list("today");
  old.scrollTop = 115;
  window.dispatchEvent(new Event("pagehide"));
  old.remove();
  main.scrollTop = 0;
  open("board");
  main.maxTop = 170;
  resize();
  assert.equal(main.scrollTop, 170);
  const today = list("today");
  today.maxTop = 240;
  await Promise.resolve();
  assert.equal(today.scrollTop, 115);
  main.maxTop = 800;
  resize();
  assert.equal(main.scrollTop, 430);
  today.scrollTop = main.scrollTop = 30;
  resize();
  assert.equal(main.scrollTop, 30);
  assert.equal(today.scrollTop, 30);
});

test("手机页面恢复纵向位置，热力图可回到最左端，手动操作取消迟到的定位", (t) => {
  const { page, list, open, resize } = workspace(t);
  open("statistics", "navigate");
  const heatmap = list("activity");
  Object.defineProperty(heatmap, "scrollWidth", {
    value: 760,
    configurable: true,
  });
  Object.defineProperty(heatmap, "clientWidth", {
    value: 350,
    configurable: true,
  });
  page.scrollTop = 540;
  window.dispatchEvent(new Event("pagehide"));
  page.scrollTop = 0;
  page.maxTop = 300;
  heatmap.scrollLeft = 410;
  open("statistics");
  assert.equal(heatmap.scrollLeft, 0);
  assert.equal(page.scrollTop, 300);
  window.dispatchEvent(new Event("wheel"));
  page.scrollTop = 110;
  page.maxTop = 900;
  resize();
  assert.equal(page.scrollTop, 110);
});

test("新开页面、不同栏目或不同账号都不套用之前的位置", (t) => {
  const { main, open } = workspace(t);
  main.maxTop = 900;
  for (const args of [
    ["diary", "navigate"],
    ["settings", "reload"],
    ["diary", "reload", "other"],
  ]) {
    open("diary", "navigate");
    main.scrollTop = 610;
    window.dispatchEvent(new Event("pagehide"));
    main.scrollTop = 0;
    open(...args);
    assert.equal(main.scrollTop, 0);
  }
});
