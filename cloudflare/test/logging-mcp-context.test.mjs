import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";
import { mcpWarning } from "../src/mcpTools.ts";

test("MCP 日志带安全的服务与工具名", (t) => {
  const warnings = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => warnings.push(entry));
  t.onTestFinished(() => vi.restoreAllMocks());

  mcpWarning("mcp.connection_failed", new Error("connection refused"), [], {
    server: "docs",
  });
  mcpWarning("mcp.call_failed", new Error("tool failed"), [], {
    server: "docs",
    tool: "lookup",
  });
  mcpWarning("mcp.close_failed", new Error("close failed"), [], {
    server: "docs",
  });

  assert.deepEqual(
    warnings.map(({ event, server, tool }) => [event, server, tool]),
    [
      ["mcp.connection_failed", "docs", undefined],
      ["mcp.call_failed", "docs", "lookup"],
      ["mcp.close_failed", "docs", undefined],
    ],
  );
  assert.ok(warnings.every(({ message }) => typeof message === "string"));
});
