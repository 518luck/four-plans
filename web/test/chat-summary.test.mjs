// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { overviewRun } from "../../shared/chatOverview.ts";
import { summarize } from "../src/chatDock/aggregate.ts";

test("同网址后续的真实标题能补全域名占位，已有标题不会被覆盖", () => {
  const url = "https://example.org/guide";
  const records = [
    {
      kind: "tool",
      toolName: "mcp__search__web_search",
      state: "complete",
      text: JSON.stringify({
        url,
        results: [{ url: url + "#overview", title: "维护手册" }],
        data: [{ url, title: "另一标题" }],
      }),
    },
  ];
  const run = overviewRun({ id: "a", records });
  assert.deepEqual(run.links, [{ url, title: "维护手册" }]);
  const previous = overviewRun({
    id: "prev",
    records: [{ ...records[0], text: JSON.stringify({ url }) }],
  });
  const { sources } = summarize([], [previous, run], []);
  assert.equal(sources.size, 1);
  assert.equal(sources.get(url).label, "维护手册");
});

test("网页结果的顶层来源与 data、results 列表一起收集并按网址去重", () => {
  const records = [
    { title: "正文", url: "https://example.org/page", data: { text: "内容" } },
    {
      title: "目录",
      link: "https://example.org/",
      results: [{ url: "https://example.org/page#part" }],
      data: [{ title: "附件", url: "https://example.org/file" }],
    },
  ].map((result) => ({
    kind: "tool",
    toolName: "mcp__search__web_search",
    state: "complete",
    text: JSON.stringify(result),
  }));
  assert.deepEqual(overviewRun({ id: "a", records }).links, [
    { title: "正文", url: "https://example.org/page" },
    { title: "目录", url: "https://example.org/" },
    { title: "附件", url: "https://example.org/file" },
  ]);
});

test("摘要只显示已提交的操作和真实交付物，区分版本与附件读取轨迹", () => {
  const messages = [
    {
      id: "a",
      role: "user",
      content: "https://not-a-source.test",
      attachments: [{ path: "xyz", name: "笔记.txt" }],
    },
    {
      id: "b",
      role: "assistant",
      content:
        "[a.xlsx](/api/chat/artifacts/b/a.xlsx) [b.pdf](/api/chat/artifacts/b/b.pdf)",
      proposal: { state: "pending" },
      toolCalls: [{ state: "failed", toolName: "create_plan" }],
    },
    {
      id: "c",
      role: "assistant",
      content: "",
      proposal: {
        state: "applied",
        kind: "board",
        changes: [{ action: "edit", title: "阅读" }],
      },
      toolCalls: [{ state: "complete", toolName: "create_plan_tag" }],
    },
  ];
  const records = [
    { kind: "system", text: "不进入摘要" },
    {
      kind: "tool",
      state: "complete",
      toolName: "read",
      args: '{"path":"xyz"}',
    },
    {
      kind: "tool",
      state: "failed",
      toolName: "web_search",
      text: '[{"url":"https://failed.test"}]',
    },
    {
      kind: "tool",
      state: "complete",
      toolName: "web_search",
      text: '{"results":[{"url":"https://example.com/#a","title":"例子"},{"url":"javascript:alert(1)"}]}',
    },
    {
      kind: "subtool",
      state: "complete",
      toolName: "fetch",
      args: '{"url":"https://example.com/#b"}',
      text: "",
    },
  ];
  const run = overviewRun({ id: "b", records });
  assert.equal(run.count, 3);
  assert.doesNotMatch(JSON.stringify(run), /不进入摘要/);
  const data = summarize(
    messages,
    [
      run,
      overviewRun({
        id: "c",
        state: "complete",
        records: [{ kind: "user", text: "标签", created: { tag: "办公" } }],
      }),
      overviewRun({
        id: "d",
        state: "failed",
        records: [{ kind: "user", text: "失败", created: { plan: "失败" } }],
      }),
    ],
    [
      { messageId: "b", name: "a.xlsx" },
      { messageId: "c", name: "a.xlsx" },
    ],
  );
  assert.equal(data.outputs.size, 1);
  assert.equal(data.outputs.get("a.xlsx")[1].preview.format, "xlsx");
  assert.deepEqual([...data.sources.keys()], ["https://example.com/"]);
  assert.equal(data.attachments.get("xyz").read, "b");
  assert.deepEqual(
    data.changes.map((item) => item.label),
    ["修改 · 阅读", "新建标签 · 办公"],
  );
});
