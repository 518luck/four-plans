import assert from "node:assert/strict";
import { createElement, useState } from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { test, vi } from "vitest";
import AiChatToolsPanel, { ToolDetails } from "../src/AiChatToolsPanel.tsx";
import { toolGuides } from "../src/ChatToolPrinciple.tsx";
import ChatToolDefinition from "../src/ChatToolDefinition.tsx";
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
        tool: { name, label: name, description: "", mode: "off", parameters },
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
    assert.equal(
      details.queryByRole("button", { name: "编辑工具定义" }),
      null,
      name,
    );
    assert.equal(details.queryByRole("button", { name: "编辑" }), null, name);
    unmount();
  }
});

test("工具列表可查看无参、可选、嵌套和图文定义，切换原理不触发保存或调用", () => {
  const save = vi.fn();
  const request = vi.spyOn(globalThis, "fetch");
  const items = [
    ["read_plans", "查看近期计划"],
    ["read_plan_board", "查看计划总览"],
    ["create_plan", "创建计划"],
    ["propose_reschedule", "计划改期草案"],
    ["set_plan_state", "搁置或移入回收站"],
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
  const headerEdit = within(recent).getByRole("button", { name: "编辑" });
  assert.ok(
    headerEdit.compareDocumentPosition(button("原理")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  );
  assert.equal(
    within(recent).queryByRole("button", { name: "编辑工具定义" }),
    null,
  );
  fireEvent.click(headerEdit);
  const editor = within(recent).getByRole("textbox", {
    name: "说明",
  });
  fireEvent.change(editor, {
    target: { value: "草稿" },
  });
  fireEvent.click(button("原理"));
  assert.ok(button("查看源码 · 3. 选取哪六条？"));
  fireEvent.click(button("返回配置"));
  assert.equal(
    within(recent).getByRole("textbox", { name: "说明" }).value,
    "草稿",
  );
  fireEvent.click(button("取消"));
  assert.match(recent.textContent, /无需传参/);
  assert.match(recent.textContent, /最多 6 条/);
  assert.ok(within(recent).getByText("标准工具定义（JSON Schema）"));
  close();

  const board = open("查看计划总览");
  const boardSchema = definition(board).parameters;
  assert.deepEqual(Object.keys(boardSchema.properties).sort(), [
    "bucket",
    "done",
    "id",
    "keyword",
    "page",
    "quoteOnly",
    "tagsOnly",
  ]);
  assert.match(board.textContent, /未列入 required 的参数可选/);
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
  const state = definition(open("搁置或移入回收站")).parameters;
  assert.deepEqual(state.properties.state.enum, ["shelved", "trashed"]);
  close();
  const read = open("读取附件");
  assert.ok(definition(read).parameters.properties.page);
  assert.match(read.textContent, /文本或图文/);
  assert.equal(save.mock.calls.length, 0);
  assert.equal(request.mock.calls.length, 0);
});

test("工具显示名称、说明和参数可编辑、校验、保存并恢复默认", async () => {
  const save = vi.fn(async () => true);
  const defaults = {
    name: "read_plans",
    label: "查看近期计划",
    description: "默认说明",
    parameters: noParameters,
  };
  const custom = {
    label: "自定义近期计划",
    description: "自定义说明",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1 },
      },
      required: ["limit"],
      additionalProperties: false,
    },
  };
  function Harness() {
    const [tool, setTool] = useState({
      ...defaults,
      defaultLabel: defaults.label,
      defaultDescription: defaults.description,
      defaultParameters: defaults.parameters,
      customized: false,
    });
    const [editing, setEditing] = useState(false);
    return createElement(
      "div",
      null,
      createElement(
        "button",
        { type: "button", onClick: () => setEditing(true) },
        "编辑",
      ),
      createElement(ChatToolDefinition, {
        tool,
        editing,
        onEditingChange: setEditing,
        save: async (patch) => {
          const ok = await save(patch);
          if (ok) {
            const isDefault =
              patch.label === defaults.label &&
              patch.description === defaults.description &&
              JSON.stringify(patch.parameters) ===
                JSON.stringify(defaults.parameters);
            setTool((current) => ({
              ...current,
              label: patch.label,
              description: patch.description,
              parameters: patch.parameters,
              customized: !isDefault,
            }));
          }
          return ok;
        },
      }),
    );
  }
  render(createElement(Harness));
  assert.ok(screen.getByText("标准工具定义（JSON Schema）"));
  assert.equal(screen.queryByRole("textbox", { name: "参数定义 JSON" }), null);
  fireEvent.click(screen.getByRole("button", { name: "编辑" }));
  let labelInput = screen.getByRole("textbox", { name: "显示名称" });
  const description = screen.getByRole("textbox", { name: "说明" });
  let editor = screen.getByRole("textbox", { name: "参数定义 JSON" });
  assert.deepEqual(
    { label: labelInput.value, description: description.value },
    { label: defaults.label, description: defaults.description },
  );
  assert.deepEqual(JSON.parse(editor.value), defaults.parameters);

  fireEvent.change(labelInput, { target: { value: "  " } });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  assert.match(screen.getByRole("alert").textContent, /请填写工具显示名称/);
  fireEvent.change(labelInput, { target: { value: "x".repeat(41) } });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  assert.match(
    screen.getByRole("alert").textContent,
    /工具显示名称最多 40 个字符/,
  );
  assert.equal(save.mock.calls.length, 0);

  fireEvent.change(labelInput, { target: { value: custom.label } });
  fireEvent.change(description, { target: { value: custom.description } });
  fireEvent.change(editor, {
    target: { value: JSON.stringify(custom.parameters, null, 2) },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  await waitFor(() => assert.equal(save.mock.calls.length, 1));
  assert.deepEqual(save.mock.calls[0][0], {
    name: "read_plans",
    label: custom.label,
    description: custom.description,
    parameters: custom.parameters,
  });
  await waitFor(() => assert.ok(screen.getByText("自定义工具定义")));
  assert.equal(screen.queryByRole("textbox", { name: "参数定义 JSON" }), null);
  assert.match(screen.getByText(/"自定义说明"/).textContent, /自定义说明/);
  assert.match(
    screen.getByText("参数").nextElementSibling.textContent,
    /全部参数必填/,
  );

  fireEvent.click(screen.getByRole("button", { name: "编辑" }));
  labelInput = screen.getByRole("textbox", { name: "显示名称" });
  editor = screen.getByRole("textbox", { name: "参数定义 JSON" });
  assert.equal(labelInput.value, custom.label);
  assert.equal(
    screen.getByRole("textbox", { name: "说明" }).value,
    custom.description,
  );
  assert.deepEqual(JSON.parse(editor.value), custom.parameters);
  fireEvent.change(screen.getByRole("textbox", { name: "说明" }), {
    target: { value: " " },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  assert.match(screen.getByRole("alert").textContent, /请填写函数说明/);
  assert.equal(save.mock.calls.length, 1);
  fireEvent.change(screen.getByRole("textbox", { name: "说明" }), {
    target: { value: custom.description },
  });
  fireEvent.change(editor, { target: { value: "{" } });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  assert.match(screen.getByRole("alert").textContent, /JSON 格式不正确/);
  fireEvent.change(editor, {
    target: { value: JSON.stringify({ type: "array" }) },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  assert.match(
    screen.getByRole("alert").textContent,
    /parameters\.type 必须是 object/,
  );
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  assert.equal(screen.queryByRole("textbox", { name: "参数定义 JSON" }), null);
  assert.match(screen.getByText(/"自定义说明"/).textContent, /自定义说明/);

  fireEvent.click(screen.getByRole("button", { name: "编辑" }));
  labelInput = screen.getByRole("textbox", { name: "显示名称" });
  editor = screen.getByRole("textbox", { name: "参数定义 JSON" });
  fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
  assert.equal(labelInput.value, defaults.label);
  assert.equal(
    screen.getByRole("textbox", { name: "说明" }).value,
    defaults.description,
  );
  assert.deepEqual(JSON.parse(editor.value), defaults.parameters);
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  await waitFor(() => assert.equal(save.mock.calls.length, 2));
  assert.deepEqual(save.mock.calls[1][0], defaults);
  await waitFor(() =>
    assert.ok(screen.getByText("标准工具定义（JSON Schema）")),
  );
});

test("保存工具定义失败时保留草稿并保持编辑状态", async () => {
  const save = vi.fn(async () => false);
  const onEditingChange = vi.fn();
  render(
    createElement(ChatToolDefinition, {
      tool: {
        name: "read_plans",
        label: "查看近期计划",
        description: "默认说明",
        parameters: noParameters,
      },
      save,
      editing: true,
      onEditingChange,
    }),
  );
  const labelInput = screen.getByRole("textbox", { name: "显示名称" });
  const description = screen.getByRole("textbox", { name: "说明" });
  fireEvent.change(labelInput, { target: { value: "新的名称" } });
  fireEvent.change(description, { target: { value: "新的说明" } });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  await waitFor(() => assert.equal(save.mock.calls.length, 1));
  assert.equal(
    screen.getByRole("textbox", { name: "显示名称" }).value,
    "新的名称",
  );
  assert.equal(screen.getByRole("textbox", { name: "说明" }).value, "新的说明");
  assert.equal(onEditingChange.mock.calls.length, 0);
});

test("列表行内编辑按钮直接打开表单，并展示自定义名称和说明", async () => {
  const save = vi.fn(async () => true);
  const parameters = {
    type: "object",
    properties: {},
    additionalProperties: false,
  };
  const items = [
    {
      name: "read_plans",
      label: "最近计划",
      description: "自定义说明",
      defaultLabel: "查看近期计划",
      defaultDescription: "默认说明",
      parameters,
      defaultParameters: parameters,
      customized: true,
      group: "system",
      mode: "on_demand",
    },
  ];
  render(
    createElement(AiChatToolsPanel, {
      section: "tools",
      visible: true,
      search: "",
      catalog: { items, save, setError() {} },
      config: {},
    }),
  );
  const row = screen.getByRole("row", { name: /最近计划/ });
  assert.match(row.textContent, /自定义说明/);
  fireEvent.click(screen.getByRole("button", { name: "编辑工具：最近计划" }));
  const dialog = screen.getByRole("dialog", { name: "最近计划" });
  const details = within(dialog);
  assert.equal(
    details.getByRole("textbox", { name: "显示名称" }).value,
    "最近计划",
  );
  assert.equal(
    details.getByRole("textbox", { name: "说明" }).value,
    "自定义说明",
  );
  assert.deepEqual(
    JSON.parse(details.getByRole("textbox", { name: "参数定义 JSON" }).value),
    parameters,
  );
  fireEvent.change(details.getByRole("textbox", { name: "显示名称" }), {
    target: { value: "新名字" },
  });
  fireEvent.click(details.getByRole("button", { name: "保存修改" }));
  await waitFor(() => assert.equal(save.mock.calls.length, 1));
  assert.deepEqual(save.mock.calls[0][0], {
    name: "read_plans",
    label: "新名字",
    description: "自定义说明",
    parameters,
  });
});
