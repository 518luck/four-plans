import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { test } from "vitest";
import { Inspector } from "../src/trajectory/Inspector.tsx";
import { layout } from "../src/trajectory/layout.ts";

function renderArgs(args, toolName = "run_skill") {
  const record = {
    id: "call",
    kind: "tool",
    step: 1,
    state: "complete",
    text: "",
    toolName,
    args: JSON.stringify(args),
  };
  const { rows } = layout(
    [{ id: "run", state: "complete", records: [record] }],
    [],
    50,
  );
  return render(
    createElement(Inspector, {
      cell: rows[0],
      cells: rows,
      request: false,
      choose() {},
      close() {},
      setWidth() {},
    }),
  );
}

test("工具参数使用 JsonTree 预览内容而不是元素个数", async () => {
  const { container } = renderArgs(
    { arguments: { url: "about:blank" }, name: "playwright__browser_navigate" },
    "mcp__magpie__call_tool",
  );
  fireEvent.click(screen.getByRole("tab", { name: "参数" }));
  await screen.findByRole("tree", { name: "JSON 内容" });
  const text = container.textContent ?? "";
  assert.match(text, /arguments:\s*\{url: "about:blank"\}/);
  assert.match(text, /name:\s*"playwright__browser_navigate"/);
  assert.doesNotMatch(text, /\{2\}/);
  assert.doesNotMatch(text, /\{1\}/);
});

test("嵌套数组也直接显示内容预览", async () => {
  const { container } = renderArgs({ commands: [[]], outputs: ["ok.txt"] });
  fireEvent.click(screen.getByRole("tab", { name: "参数" }));
  await screen.findByRole("tree", { name: "JSON 内容" });
  const text = container.textContent ?? "";
  assert.match(text, /commands:\s*\[\[\]\]/);
  assert.match(text, /outputs:\s*\["ok\.txt"\]/);
  assert.doesNotMatch(text, /\{2\}/);
  assert.doesNotMatch(text, /\[1\]/);
});
