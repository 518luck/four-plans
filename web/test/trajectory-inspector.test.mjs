import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

test("参数标题行提供全部展开、全部收缩和复制", async () => {
  const { container } = renderArgs({
    outer: { a: 1, b: 2, c: 3, d: 4, e: "HIDDEN_VALUE" },
  });
  const heading = screen.getByRole("heading", { name: "参数", level: 4 });
  const header = heading.parentElement;
  assert.ok(header);
  for (const label of ["全部展开", "全部收缩", "复制"])
    assert.ok(header.textContent?.includes(label), label);
  const text = () => container.textContent ?? "";
  assert.doesNotMatch(text(), /HIDDEN_VALUE/);

  fireEvent.click(screen.getByRole("button", { name: "全部展开" }));
  await waitFor(() => assert.match(text(), /HIDDEN_VALUE/));

  fireEvent.click(screen.getByRole("button", { name: "全部收缩" }));
  await waitFor(() => assert.doesNotMatch(text(), /HIDDEN_VALUE/));
});
