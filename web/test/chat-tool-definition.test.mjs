import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { test, vi } from "vitest";
import AiChatToolsPanel, { ToolDetails } from "../src/AiChatToolsPanel.tsx";
import { toolGuides } from "../src/ChatToolPrinciple.tsx";

test("内置工具详情直接列出函数、参数和返回值，示例中的字段都有定义", () => {
  for (const [name, guide] of Object.entries(toolGuides)) {
    const { unmount } = render(
      createElement(ToolDetails, {
        tool: { name, label: name, mode: "off" },
        onClose() {},
      }),
    );
    const dialog = screen.getByRole("dialog", { name });
    const signature = dialog.querySelector("pre")?.textContent;
    assert.ok(signature?.startsWith(name + "("), name);
    assert.match(signature, /→ (JSON )?文本/, name);
    for (const key of Object.keys(guide.args)) {
      assert.match(signature, new RegExp("\\b" + key + "\\??:"), name);
    }
    const details = within(dialog);
    assert.ok(details.getByText("参数").nextElementSibling.textContent, name);
    assert.ok(details.getByText("返回值").nextElementSibling.textContent, name);
    unmount();
  }
});

test("工具列表可查看无参、可选、嵌套和图文定义，切换原理不触发保存或调用", () => {
  const save = vi.fn();
  const request = vi.spyOn(globalThis, "fetch");
  const items = [
    ["read_plans", "查看近期计划"],
    ["create_plan", "创建计划"],
    ["propose_reschedule", "计划改期草案"],
    ["show_plan_board", "切换看板视图"],
    ["read", "读取附件"],
  ].map(([name, label]) => ({
    name,
    label,
    group: name === "read" ? "attachments" : "system",
    mode: name === "create_plan" ? "off" : "on_demand",
    description: "",
  }));
  render(
    createElement(AiChatToolsPanel, {
      section: "tools",
      visible: true,
      search: "",
      catalog: { items, save, setError() {} },
      config: {},
    }),
  );
  const button = (name) => screen.getByRole("button", { name });
  function open(label) {
    fireEvent.click(button("工具详情：" + label));
    return screen.getByRole("dialog", { name: label });
  }
  const close = () => fireEvent.click(button("关闭弹窗"));

  const recent = open("查看近期计划");
  assert.match(
    recent.textContent,
    /read_plans\(\) → 文本.*无需传参.*最多 6 条/,
  );
  fireEvent.click(button("原理"));
  assert.ok(button("查看源码 · 3. 选取哪六条？"));
  fireEvent.click(button("返回配置"));
  assert.ok(within(recent).getByText("函数定义"));
  close();

  const create = open("创建计划");
  assert.match(create.textContent, /已关闭/);
  assert.match(
    create.textContent,
    /title: string[\s\S]*date: string[\s\S]*bucket: "today" \| "three" \| "week" \| "month"/,
  );
  assert.match(create.textContent, /tagIds\?: string\[\]/);
  assert.match(create.textContent, /reminderAdvance\?: integer/);
  close();

  const draft = open("计划改期草案");
  assert.match(
    draft.textContent.replace(/\s+/g, " "),
    /moves: \{ id: string, date: string \}\[\]/,
  );
  assert.match(draft.textContent, /确认后才会改期/);
  close();
  assert.match(
    open("切换看板视图").textContent.replace(/\s+/g, " "),
    /completed\?: \{ bucket: .*expanded: boolean \}/,
  );
  close();
  assert.match(
    open("读取附件").textContent,
    /page\?: integer[\s\S]*文本或图文/,
  );
  assert.equal(save.mock.calls.length, 0);
  assert.equal(request.mock.calls.length, 0);
});
