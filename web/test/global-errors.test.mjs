import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";
import LazySection from "../src/LazySection.tsx";
import RootErrorBoundary from "../src/RootErrorBoundary.tsx";
import {
  installGlobalErrorHandlers,
  resetGlobalErrorLogging,
  uninstallGlobalErrorHandlers,
} from "../src/globalErrors.ts";

function errors(t) {
  const result = [];
  vi.spyOn(logger, "error").mockImplementation((entry) => result.push(entry));
  t.onTestFinished(() => uninstallGlobalErrorHandlers());
  return result;
}

test("全局监听记录未捕获异常和未处理拒绝，重复错误只记一次", (t) => {
  const logs = errors(t);
  resetGlobalErrorLogging();
  installGlobalErrorHandlers();
  const failure = new Error("boom token=private-token");
  failure.stack = "Error: boom token=private-token\n    at run (main.ts:1:2)";
  window.dispatchEvent(
    new ErrorEvent("error", { error: failure, message: failure.message }),
  );
  window.dispatchEvent(
    new ErrorEvent("error", { error: failure, message: failure.message }),
  );
  window.dispatchEvent(
    new ErrorEvent("error", {
      error: new Error("second failure"),
      message: "second failure",
    }),
  );
  const rejection = Object.assign(new Event("unhandledrejection"), {
    promise: Promise.resolve(),
    reason: new TypeError("promise failed"),
  });
  window.dispatchEvent(rejection);

  expect(logs.map((entry) => entry.event)).toEqual([
    "ui.uncaught_error",
    "ui.uncaught_error",
    "ui.unhandled_rejection",
  ]);
  expect(logs[0].message).toBe("boom token=[REDACTED]");
  expect(logs[0].errorType).toBe("Error");
  expect(logs[1].message).toBe("second failure");
  expect(logs[2].message).toBe("promise failed");
  expect(logs[2].errorType).toBe("TypeError");
});

test("根错误边界记录 ui.root_failed 与 componentStack 并显示可重载提示", (t) => {
  const logs = errors(t);
  vi.spyOn(console, "error").mockImplementation(() => {});
  function Broken() {
    throw new Error("render failed");
  }
  render(createElement(RootErrorBoundary, null, createElement(Broken)));
  expect(screen.getByRole("alert").textContent).toContain("重新加载页面");
  expect(logs).toHaveLength(1);
  expect(logs[0].event).toBe("ui.root_failed");
  expect(logs[0].message).toBe("render failed");
  expect(logs[0].componentStack).toContain("Broken");
});

test("局部错误边界记录 componentStack、边界名并遮盖已知敏感值", (t) => {
  const logs = errors(t);
  vi.spyOn(console, "error").mockImplementation(() => {});
  function Broken() {
    throw new Error("section failed private-body");
  }
  render(
    createElement(
      LazySection,
      {
        fallback: createElement("p", null, "loading"),
        failure: createElement("p", null, "failed"),
        name: "chat",
        secrets: ["private-body"],
      },
      createElement(Broken),
    ),
  );
  expect(screen.getByText("failed")).toBeTruthy();
  expect(logs).toHaveLength(1);
  expect(logs[0].event).toBe("ui.section_failed");
  expect(logs[0].boundary).toBe("chat");
  expect(logs[0].message).toBe("section failed [REDACTED]");
  expect(logs[0].componentStack).toContain("Broken");
});
