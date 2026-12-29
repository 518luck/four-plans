import assert from "node:assert/strict";
import { createElement } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { test, vi } from "vitest";
import AgentLoopPanel from "../src/AgentLoopPanel.tsx";
import { productSkillName } from "../../shared/systemSkills.ts";

const button = (name) => screen.getByRole("button", { name });
const click = (name) => fireEvent.click(button(name));
const current = () =>
  screen.getByRole("button", { current: "step" }).textContent;
const detail = () =>
  screen.getByRole("heading", { level: 2 }).parentElement.textContent;

test("读手册先给目录，两次工具结果分别带回索引和计划章节，再回复", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(createElement(AgentLoopPanel));
  assert.ok(button("上一步").disabled);
  assert.match(current(), /组装上下文/);
  assert.ok(detail().includes(productSkillName));
  assert.doesNotMatch(detail(), /references\/|重要程度/);

  for (const [node, text] of [
    [/模型判断/, /load_skill\(.*name/],
    [/执行工具/, /SKILL\.md/],
    [/接收结果/, /references\/plans\.md/],
    [/组装上下文/, /技能说明和章节索引/],
    [/模型判断/, /load_skill\(.*path: "references\/plans.md"/],
    [/执行工具/, /只读取指定章节/],
    [/接收结果/, /重要程度/],
    [/组装上下文/, /技能说明和章节索引.*计划章节/],
    [/模型判断/, /没有再请求工具/],
    [/回复用户/, /模型 3 次，调用工具 2 次/],
  ]) {
    click("下一步");
    assert.match(current(), node);
    assert.match(detail(), text);
  }
  assert.ok(button("下一步").disabled);
  click("上一步");
  assert.match(current(), /模型判断/);
  click(/回复用户/);
  assert.match(detail(), /1 到 5 星/);
  assert.equal(fetch.mock.calls.length, 0);
});

test("切换示例清空进度，查询计划按需执行，直接回答跳过工具", () => {
  render(createElement(AgentLoopPanel));
  click("查询计划");
  assert.match(detail(), /read_plans/);
  assert.doesNotMatch(detail(), /未完成/);
  click(/执行工具/);
  assert.match(detail(), /read_plans\(\{\}\)/);
  assert.match(screen.getByText(/^工具调用/).textContent, /工具调用\s*1\s*次/);
  click(/接收结果/);
  assert.match(detail(), /未完成/);
  click("下一步");
  assert.match(detail(), /近期计划查询结果/);
  click("直接回答");
  assert.match(current(), /组装上下文/);
  assert.ok(button(/执行工具/).disabled);
  assert.ok(button(/接收结果/).disabled);
  click("下一步");
  assert.match(current(), /模型判断/);
  click("下一步");
  assert.match(detail(), /模型 1 次，调用工具 0 次/);
  assert.match(screen.getByText(/^工具调用/).textContent, /工具调用\s*0\s*次/);
});

test("可暂停、自动停在回复、重播，切换示例会停止播放", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const tick = () =>
    act(() => {
      vi.advanceTimersByTime(5000);
    });
  render(createElement(AgentLoopPanel));
  click("直接回答");
  click("播放");
  await tick();
  assert.match(current(), /模型判断/);
  click("暂停");
  await tick();
  assert.match(current(), /模型判断/);
  click("播放");
  await tick();
  assert.match(current(), /回复用户/);
  click("重播");
  assert.match(current(), /组装上下文/);
  click("查询计划");
  await tick();
  assert.ok(button("上一步").disabled);
  assert.ok(button("播放"));
});

test("原理说明可核对项目和实际依赖中的关键片段", () => {
  const { container } = render(createElement(AgentLoopPanel));
  for (const [name, expected] of [
    [/查看源码 · 模型能看到/, /messages:[\s\S]*tools: tools\.map/],
    [
      /查看源码 · Skill/,
      /SELECT name, description[\s\S]*load_skill[\s\S]*productFiles\.get[\s\S]*run_skill/,
    ],
    [
      /查看源码 · 工具在哪/,
      /validator\.validate[\s\S]*createToolResultMessage/,
    ],
    [
      /查看源码 · 一次提问/,
      /dsh-agent-loop[\s\S]*toolCalls\.length === 0[\s\S]*tools\.execute[\s\S]*next-step/,
    ],
  ]) {
    click(name);
    assert.match(container.textContent, expected);
  }
  assert.ok(
    screen
      .getByRole("link", { name: /Agent Skills/ })
      .href.startsWith("https://agentskills.io/"),
  );
});
