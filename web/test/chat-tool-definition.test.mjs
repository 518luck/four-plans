import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { test, vi } from "vitest";
import AiChatToolsPanel, { ToolDetails } from "../src/AiChatToolsPanel.tsx";
import { toolGuides } from "../src/ChatToolPrinciple.tsx";
import {
  createPlanParameters,
  fileToolParameters,
  historyParameters,
  noParameters,
  rescheduleParameters,
} from "../../shared/chatToolParameters.ts";
import { boardToolParameters } from "../../shared/boardToolParameters.ts";

function parametersFor(name) {
  if (name === "read_plans" || name === "read_quit_summary")
    return noParameters;
  if (name === "create_plan") return createPlanParameters;
  if (name === "propose_reschedule") return rescheduleParameters;
  if (name === "read_history")
    return historyParameters(["memory", "plans", "diary"]);
  if (Object.hasOwn(boardToolParameters, name))
    return boardToolParameters[name];
  return fileToolParameters[name];
}

test("内置工具详情展示标准 JSON Schema 定义和返回值", () => {
  for (const [name, guide] of Object.entries(toolGuides)) {
    const parameters = parametersFor(name);
    assert.ok(parameters, name);
    const { unmount } = render(
      createElement(ToolDetails, {
        tool: { name, label: name, mode: "off", parameters },
        onClose() {},
      }),
    );
    const dialog = screen.getByRole("dialog", { name });
    const definition = JSON.parse(
      dialog.querySelector("pre")?.textContent ?? "",
    );
    assert.equal(definition.name, name);
    assert.deepEqual(definition.parameters, parameters);
    for (const key of Object.keys(guide.args)) {
      assert.ok(
        Object.hasOwn(definition.parameters.properties ?? {}, key),
        name + "." + key,
      );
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
    parameters: parametersFor(name),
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
  const definition = (dialog) =>
    JSON.parse(dialog.querySelector("pre").textContent);
  const close = () => fireEvent.click(button("关闭弹窗"));

  const recent = open("查看近期计划");
  assert.deepEqual(definition(recent), {
    name: "read_plans",
    description: "",
    parameters: noParameters,
  });
  assert.match(recent.textContent, /无需传参/);
  assert.match(recent.textContent, /最多 6 条/);
  fireEvent.click(button("原理"));
  assert.ok(button("查看源码 · 3. 选取哪六条？"));
  fireEvent.click(button("返回配置"));
  assert.ok(within(recent).getByText("标准工具定义（JSON Schema）"));
  close();

  const create = open("创建计划");
  assert.match(create.textContent, /已关闭/);
  const createSchema = definition(create).parameters;
  assert.deepEqual(Object.keys(createSchema.properties).sort(), [
    "bucket",
    "date",
    "importance",
    "notes",
    "reminderAdvance",
    "reminderDate",
    "reminderTime",
    "tagIds",
    "title",
  ]);
  assert.deepEqual(createSchema.properties.bucket.enum, [
    "today",
    "three",
    "week",
    "month",
  ]);
  assert.ok(createSchema.required.includes("title"));
  close();

  const draft = open("计划改期草案");
  assert.ok(definition(draft).parameters.properties.moves);
  assert.match(draft.textContent, /确认后才会改期/);
  close();
  const view = definition(open("切换看板视图")).parameters;
  assert.ok(view.properties.completed);
  close();
  const read = open("读取附件");
  assert.ok(definition(read).parameters.properties.page);
  assert.match(read.textContent, /文本或图文/);
  assert.equal(save.mock.calls.length, 0);
  assert.equal(request.mock.calls.length, 0);
});
