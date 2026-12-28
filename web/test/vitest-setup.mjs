import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom 的 WAAPI 在 cancel 时会 reject finished，motion 未处理该 rejection。
// 移除 animate 让 motion 回到 JS 动画路径，避免测试因未处理异常失败。
if (typeof Element !== "undefined" && "animate" in Element.prototype)
  delete Element.prototype.animate;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (typeof document !== "undefined") document.body.innerHTML = "";
});
