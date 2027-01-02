// @vitest-environment node
import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { sendAiChatMessage } from "../src/api.ts";
import {
  layout,
  folding,
  ledger,
  searchable,
  matches,
  preview,
  withLegacy,
} from "../src/trajectory/layout.ts";
import {
  deriveTrajectoryTimeline,
  trajectoryTimelineFocusIndexes,
} from "../src/trajectory/timeline.ts";
import { replyThinking } from "../../shared/trajectory.ts";
import { toolCallSummary } from "../../shared/toolCallSummary.ts";
import { createReplyPlayback } from "../src/chatStream.ts";
import { createTraceStream } from "../src/trajectory/stream.ts";

const record = (id, kind, startedAt, endedAt, extra = {}) => ({
  id,
  kind,
  startedAt,
  endedAt,
  state: "complete",
  step: 1,
  text: id,
  ...extra,
});
const run = {
  id: "one",
  state: "complete",
  records: [
    record("input", "user", 0),
    record("first", "message", 100, 900, { firstTokenAt: 300 }),
    record("a", "tool", 1000, 1600, {
      callId: "call_a",
      toolName: "read_plans",
      args: '{"query":"今天"}',
    }),
    record("b", "tool", 1200, 1400, {
      callId: "call_b",
      toolName: "read_plans",
      state: "failed",
    }),
    record("second", "message", 1900, 2400, { step: 2, firstTokenAt: 2000 }),
  ],
};

test("equal spans and compressed time preserve parallel overlap and both range edges", () => {
  const { turns, rows } = layout([run], [], 50);
  const equal = deriveTrajectoryTimeline(turns);
  assert.deepEqual(
    equal.spans.map((s) => [s.start, s.end, s.lane]),
    [
      [0, 1, 0],
      [1, 2, 1],
      [2, 3, 2],
      [3, 4, 2],
      [4, 5, 1],
    ],
  );
  const timed = deriveTrajectoryTimeline(turns, "duration");
  assert.deepEqual(
    timed.spans.map((s) => [s.start, s.end]),
    [
      [0, 0],
      [0, 800],
      [800, 1400],
      [1000, 1200],
      [1400, 1900],
    ],
  );
  assert.equal(timed.spans[3].isError, true);
  assert.deepEqual(
    [
      ...trajectoryTimelineFocusIndexes(
        turns,
        { start: 1000, end: 1400 },
        "duration",
      ),
    ],
    [2, 3, 4],
  );
  assert.equal(rows[1].assistantMetrics.firstTokenTime, 300);
  assert.equal(rows[1].timeSeconds, 0.8);
});
test("three independent folds survive search across schema, tool names and arguments", () => {
  const nested = record("sub", "subtool", 1100, 1150, {
    parentCallId: "call_a",
    toolName: "subread",
    schema: "Deadline",
  });
  const { rows } = layout(
    [],
    [{ ...run, records: run.records.toSpliced(3, 0, nested) }],
    50,
  );
  const { groups, byType } = folding(rows);
  assert.deepEqual(byType, {
    轮次: ["turn-one"],
    调用: ["first"],
    子调用: ["a"],
    扩展: [],
  });
  const folded = new Set(Object.values(byType).flat());
  const index = new Map(rows.map((row) => [row.id, searchable(row)]));
  const show = (q = "") =>
    ledger(rows, groups, folded, matches(rows, q, index));
  assert.equal(show().length, 2);
  assert.deepEqual(
    show("  Read_PLANS 今天 ").map((r) => r.key),
    ["a"],
  );
  assert.deepEqual(
    show("deadline SUBREAD").map((r) => r.key),
    ["sub"],
  );
  assert.equal(show("assistant").length, 2);
  assert.equal(show().length, 2);
  folded.delete("turn-one");
  assert.equal(show().length, 4);
  folded.delete("first");
  assert.equal(show()[3].fold, "a");
  assert.equal(
    preview({ ...nested, text: "# **标题**\n[链接](url)" }),
    "标题 链接",
  );
  assert.equal(preview({ ...nested, text: "文".repeat(800) }).length, 513);
});
test("tool failure names and codes stay searchable", () => {
  const failed = record("failed", "tool", 1000, 1200, {
    callId: "call_failed",
    toolName: "run_skill",
    state: "failed",
    errorName: "ToolArgsError",
    errorCode: "INVALID_ARGS",
  });
  const { rows } = layout(
    [{ id: "run", state: "failed", records: [failed] }],
    [],
    50,
  );
  assert.match(searchable(rows[0]), /toolargserror/);
  assert.match(searchable(rows[0]), /invalid_args/);
});
test("an untraced turn has text but no fabricated timing, request or tool", () => {
  const history = withLegacy(
    [{ id: "old", records: [], turn: 7 }],
    [
      { id: "x", role: "user", content: "以前的问题" },
      { id: "old", role: "assistant", content: "以前的回复" },
    ],
  );
  const { rows, turns } = layout(history, [], 50);
  assert.deepEqual(
    rows.map((c) => c.kind),
    ["user", "message"],
  );
  assert.equal(rows[1].request, undefined);
  assert.equal(rows[1].turn, 7);
  assert.equal(deriveTrajectoryTimeline(turns, "duration"), null);
});
test("history window keeps absolute turn numbers and merges live rows and system changes by identity", () => {
  const history = Array.from({ length: 12 }, (_, i) => ({
    id: "r" + i,
    turn: i + 9,
    records: [
      record("s" + i, "system", 0, 0, { tools: ["a"], prompt: "角色" }),
      record("u" + i, "user", 0),
      record("m" + i, "message", 1, 2),
    ],
  }));
  const live = {
    id: "r11",
    records: [
      record("new", "system", 0, 0, { tools: ["b"], prompt: "角色" }),
      record("live", "message", 1, 2),
    ],
  };
  const { rows, hasEarlier } = layout(history, [live], 4);
  assert.equal(hasEarlier, true);
  assert.equal(rows.length, 6);
  assert.equal(rows.at(-1).turn, 20);
  assert.match(rows.at(-2).changes, /新增工具 b\n移除工具 a/);
  assert.equal(layout(history, [], 50).rows.length, 25);
  assert.equal(history.at(-1).records.length, 3);
});
test("跨标签页刷新轨迹时，已完成的本地轮次保持原位，新的实时轮次追加到末尾", () => {
  const history = [
    { id: "local", turn: 6, records: [record("stored", "user", 0)] },
    {
      id: "other",
      turn: 7,
      state: "failed",
      records: [record("other", "user", 1)],
    },
  ];
  const live = [
    { id: "local", state: "complete", records: [record("local", "user", 0)] },
    { id: "sending", state: "running", records: [record("next", "user", 2)] },
  ];
  assert.deepEqual(
    layout(history, live, 50).rows.map((r) => [r.turn, r.id]),
    [
      [6, "local"],
      [7, "other"],
      [8, "next"],
    ],
  );
  assert.deepEqual(
    layout(history, live, 1).rows.map((r) => r.id),
    ["other", "next"],
  );
});
test("chat shows only public thoughts from active and successful model steps", () => {
  const run = {
    records: [
      { kind: "message", state: "failed", thinking: "重试前" },
      { kind: "tool", state: "complete", thinking: "工具" },
      { kind: "message", state: "complete", thinking: " " },
    ],
  };
  assert.equal(replyThinking(run), undefined);
  run.records.push(
    { id: "m1", kind: "message", state: "complete", thinking: "第一步" },
    { kind: "tool", toolName: "read", state: "complete" },
    { kind: "subtool", toolName: "grep", state: "complete" },
    { kind: "tool", toolName: "read", state: "failed" },
    { id: "m2", kind: "message", state: "running", thinking: "第二步" },
  );
  assert.deepEqual(replyThinking(run), [
    { id: "m1", text: "第一步", afterTools: 0 },
    { id: "m2", text: "第二步", afterTools: 2, active: true },
  ]);
});

test("思考单独起止，工具执行和后续正文不延长上一段耗时", () => {
  const trace = createTraceStream();
  let seq = 0;
  const receive = (record) =>
    trace.receive({ runId: "one", seq: ++seq, record });
  const first = record("m1", "message", 10, undefined, {
    text: "",
    state: "running",
    thinkingStartedAt: 1000,
  });
  receive(first);
  trace.receive({ runId: "one", seq: ++seq, id: "m1", thinkingDelta: "规划" });
  assert.equal(trace.thoughts()[0].startedAt, 1000);
  const stopped = { ...first, thinking: "规划", thinkingDurationMs: 3200 };
  receive(stopped);
  const frozen = { id: "m1", text: "规划", afterTools: 0, durationMs: 3200 };
  assert.deepEqual(trace.thoughts(), [frozen]);
  receive({ ...stopped, preparingTool: true });
  receive({ ...stopped, state: "complete", endedAt: 5000 });
  receive(record("t", "tool", 5000, 60000, { toolName: "run_skill" }));
  const second = record("m2", "message", 60000, undefined, {
    text: "",
    state: "running",
    thinking: "检查",
    thinkingStartedAt: 61000,
  });
  receive(second);
  const next = { id: "m2", text: "检查", afterTools: 1 };
  assert.deepEqual(trace.thoughts(), [
    frozen,
    { ...next, active: true, startedAt: 61000 },
  ]);
  receive({ ...second, thinkingDurationMs: 0 });
  trace.liveText("完成");
  trace.finish("one", "complete");
  assert.deepEqual(trace.thoughts(), [frozen, { ...next, durationMs: 0 }]);
});

test("工具摘要按记录 ID 更新，不重复统计同一次执行，只带出参数摘要", () => {
  const stream = createTraceStream();
  stream.start("a", "查计划");
  const tool = { ...run.records[2], state: "running", replyOffset: 5 };
  const receive = (seq, record) => stream.receive({ runId: "a", seq, record });
  receive(1, tool);
  assert.deepEqual(stream.toolCalls(), [
    {
      id: "a",
      state: "running",
      toolName: "read_plans",
      summary: "今天",
      replyOffset: 5,
    },
  ]);
  receive(2, { ...tool, text: "中间结果" });
  receive(3, { ...tool, state: "complete" });
  receive(2, tool);
  receive(4, { ...tool, id: "b", state: "failed" });
  const calls = stream.toolCalls();
  assert.deepEqual(
    calls.map(({ state }) => state),
    ["complete", "failed"],
  );
  receive(5, record("compress", "compacted", 3, 4));
  receive(6, record("msg", "message", 4, 5, { state: "running" }));
  stream.liveText("回复正文");
  assert.equal(stream.toolCalls(), calls);
  receive(7, { ...tool, id: "c" });
  stream.finish("a", "interrupted");
  assert.equal(stream.toolCalls().at(-1).state, "interrupted");
  stream.start("next", "下一轮");
  assert.equal(stream.toolCalls(), undefined);
});

test("运行沙盒命令的输出提供给对话步骤，失败回复不带出输出", () => {
  const stream = createTraceStream();
  stream.start("live", "生成执行单");
  const tool = record("t", "tool", 1, 2, {
    toolName: "run_skill",
    state: "complete",
    text: "node\nwritten 11416\n[输出已截断：显示前 2000 字节 / 共 6001 字节；完整输出已保存为 command-output-1.log]",
    args: '{"commands":[["node","build.js"]],"outputs":[]}',
    replyOffset: 0,
  });
  stream.receive({ runId: "live", seq: 1, record: tool });
  assert.deepEqual(stream.toolCalls(), [
    {
      id: "t",
      toolName: "run_skill",
      summary: "node build.js",
      output: tool.text,
      commands: [["node", "build.js"]],
      state: "complete",
      replyOffset: 0,
    },
  ]);
  stream.receive({ runId: "live", seq: 2, record: { ...tool, state: "failed" } });
  stream.finish("live", "failed");
  const failed = stream.failedReply("live");
  assert.equal("output" in failed.toolCalls[0], false);
  assert.equal("commands" in failed.toolCalls[0], false);
  assert.doesNotMatch(JSON.stringify(failed), /written 11416|command-output-1/);
});

test("运行沙盒命令摘要不按固定字符数截断完整命令", () => {
  const script = "echo " + "x".repeat(260);
  const summary = toolCallSummary(
    "run_skill",
    JSON.stringify({ commands: [["bash", "-lc", script]], outputs: [] }),
  );
  assert.equal(summary, "bash -lc " + script);
});

test("工具参数摘要按工具类型取首行，保留原始参数作为兜底", () => {
  assert.equal(
    toolCallSummary(
      "run_skill",
      JSON.stringify({
        commands: [
          ["node", "build.js"],
          ["python3", "x.py"],
        ],
      }),
    ),
    "node build.js",
  );
  assert.equal(
    toolCallSummary(
      "run_skill",
      JSON.stringify({ outputs: ["城市读书会执行单.docx"] }),
    ),
    "城市读书会执行单.docx",
  );
  assert.equal(
    toolCallSummary(
      "run_skill",
      JSON.stringify({ webUrl: "https://example.com" }),
    ),
    "https://example.com",
  );
  assert.equal(
    toolCallSummary("read", JSON.stringify({ path: "报告.pdf" })),
    "报告.pdf",
  );
  assert.equal(
    toolCallSummary("grep", JSON.stringify({ pattern: "预算" })),
    "预算",
  );
  assert.equal(
    toolCallSummary(
      "read_history",
      JSON.stringify({ keyword: "搬家\n第二行" }),
    ),
    "搬家",
  );
  assert.equal(
    toolCallSummary(
      "propose_reschedule",
      JSON.stringify({
        moves: [
          { id: "1", date: "2027-01-17" },
          { id: "2", date: "2027-01-17" },
        ],
      }),
    ),
    "2027-01-17",
  );
  assert.equal(
    toolCallSummary(
      "skill",
      JSON.stringify({ name: "office-docx", path: "SKILL.md" }),
    ),
    undefined,
  );
  assert.equal(
    toolCallSummary(
      "skill",
      JSON.stringify({ name: "office-docx", path: "references/a.md" }),
    ),
    "references/a.md",
  );
  assert.equal(
    toolCallSummary(
      "create_plan",
      JSON.stringify({ title: "周报", date: "2027-01-16" }),
    ),
    "周报",
  );
  assert.equal(
    toolCallSummary("mcp__github__search", JSON.stringify({ query: "读书会" })),
    "读书会",
  );
  assert.equal(
    toolCallSummary("unknown", JSON.stringify({ a: 1, b: "备选" })),
    "备选",
  );
  assert.equal(toolCallSummary("unknown", "raw-line\nsecond"), "raw-line");
  assert.equal(
    toolCallSummary("read_plans", JSON.stringify({ query: "今天" })),
    "今天",
  );
  assert.equal(toolCallSummary("ls", "{}"), undefined);
});

test("thinking bursts play progressively and reply text never restarts them", (t) => {
  const frames = [];
  globalThis.requestAnimationFrame = (draw) => frames.push(draw);
  t.onTestFinished(() => {
    delete globalThis.requestAnimationFrame;
  });
  const trace = createTraceStream();
  const step = record("m", "message", 0, undefined, {
    state: "running",
    thinking: "第一步",
  });
  trace.receive({ runId: "one", seq: 1, record: step });
  const playback = createReplyPlayback();
  const received = [];
  const stop = trace.thinking("m").subscribe((text) => {
    playback.receive(text, received.length * 300);
    received.push(text);
  });
  const first = playback.advance(250);
  assert.equal(first.text, "第一步");
  trace.liveText("正文");
  frames.shift()();
  assert.deepEqual(received, ["第一步"]);

  const burst = "继续分析。".repeat(25);
  trace.receive({ runId: "one", seq: 2, id: "m", thinkingDelta: burst });
  frames.shift()();
  const partial = playback.advance(330);
  assert.ok(partial.text.startsWith("第一步") && partial.text.length > 3);
  assert.deepEqual(partial.additions[0], first.additions[0]);
  assert.equal(partial.additions.at(-1).start, first.text.length);
  assert.ok(partial.text.length < received[1].length);
  assert.equal(playback.advance(550).text, "第一步" + burst);

  trace.receive({ runId: "one", seq: 3, record: { ...step, state: "failed" } });
  frames.shift()();
  assert.deepEqual(playback.advance(620), { text: "", additions: [] });
  stop();
  trace.receive({ runId: "one", seq: 4, record: step });
  assert.equal(frames.length, 0);
});

test("split NDJSON, duplicate events and final text share a single live row with independent thinking", async (t) => {
  const trace = createTraceStream();
  const initial = {
    type: "trajectory",
    runId: "one",
    seq: 1,
    record: record("m", "message", 0, undefined, {
      text: "",
      state: "running",
    }),
  };
  const thought = {
    type: "trajectory",
    runId: "one",
    seq: 2,
    id: "m",
    thinkingDelta: "思考",
  };
  const events = [
    initial,
    thought,
    thought,
    { type: "delta", text: "回答" },
    { type: "done", result: { ok: true } },
  ];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, options) => {
    assert.equal(options.headers.Accept, "application/x-ndjson; trajectory=1");
    const bytes = new TextEncoder().encode(
      events.map((e) => JSON.stringify(e)).join("\n"),
    );
    return new Response(
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < bytes.length; i += 7)
            controller.enqueue(bytes.slice(i, i + 7));
          controller.close();
        },
      }),
    );
  });
  assert.deepEqual(
    await sendAiChatMessage(
      {},
      new AbortController().signal,
      trace.liveText,
      trace.receive,
    ),
    { ok: true },
  );
  const [item] = trace.snapshot()[0].records;
  assert.equal(trace.thoughts()[0].text, "思考");
  assert.equal(item.thinking, "思考");
  assert.equal(item.text, "回答");
  trace.receive({
    ...initial,
    seq: 3,
    record: { ...item, text: "完整回答", state: "complete" },
  });
  trace.liveText("回答");
  trace.finish("one", "interrupted");
  trace.receive({ ...initial, seq: 4 });
  const [last] = trace.snapshot()[0].records;
  assert.equal(last.state, "interrupted");
  assert.equal(last.text, "完整回答");
  assert.equal(trace.snapshot()[0].records.length, 1);
});

test("the read-only program view uses recorded schema hints and preserves source", async () => {
  const { codeProgram } = await import("../src/trajectory/code-program.ts");
  const tool = {
    kind: "tool",
    toolName: "run_code",
    args: JSON.stringify({ code: "  x = 2\n" }),
  };
  const schema = JSON.stringify({
    description: "Execute a program in `Python`",
  });
  assert.equal(codeProgram({ ...tool, schema }).language, "python");
  assert.equal(codeProgram({ ...tool, schema }).source, "  x = 2\n");
  const conflict = JSON.stringify({
    parameters: {
      properties: { code: { description: "Python or TypeScript" } },
    },
  });
  assert.equal(codeProgram({ ...tool, schema: conflict }).language, undefined);
  assert.equal(codeProgram({ ...tool, toolName: "read_plans" }), undefined);
});

test("a local prompt is replaced by the first server event and preflight errors leave no phantom run", () => {
  const store = createTraceStream();
  store.start("one", "新消息");
  assert.equal(store.snapshot()[0].records[0].text, "新消息");
  store.receive({
    type: "trajectory",
    runId: "one",
    seq: 1,
    record: run.records[0],
  });
  assert.deepEqual(store.snapshot()[0].records, [run.records[0]]);
  store.finish("one", "complete");
  store.start("two", "发送前报错");
  store.finish("two", "failed");
  assert.equal(store.snapshot().length, 1);
});

test("a thousand records keep their keys through paging, folds and new live turns", () => {
  const runs = Array.from({ length: 201 }, (_, i) => ({
    id: String(i),
    records: run.records.map((record) => ({
      ...record,
      id: i + "-" + record.id,
    })),
  }));
  for (const limit of [49, 50, 51, 100, 101, 1000, 1005]) {
    const { rows, hasEarlier } = layout(runs, [run], limit);
    assert.equal(rows.length, limit + 5);
    assert.equal(hasEarlier, limit < 1005);
    assert.equal(rows.at(-6).id, "200-second");
    assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
    const { groups, byType } = folding(rows);
    const folded = ledger(rows, groups, new Set(byType.轮次), null);
    assert.deepEqual(
      folded.at(-1).boundaries.map((b) => b.id),
      ["first", "second"],
    );
  }
});

test("标题独立占用模型时间线，支持搜索输入及失败原因", () => {
  const title = record("title", "generate_title", 2400, 2550, {
    text: "",
    step: 3,
    state: "failed",
    error: "模型接口返回错误（HTTP 503）",
    prompt: "四格计划附件功能",
    model: "small",
  });
  const { turns, rows } = layout(
    [{ ...run, records: [...run.records, title] }],
    [],
    50,
  );
  const cell = rows.at(-1);
  assert.equal(cell.request, 3);
  assert.equal(cell.timeSeconds, 0.15);
  assert.equal(deriveTrajectoryTimeline(turns).spans.at(-1).lane, 3);
  const { groups, byType } = folding(rows);
  assert.deepEqual(byType.扩展, ["title"]);
  assert.equal(ledger(rows, groups, new Set(), null).at(-1).modelRow, true);
  assert.equal(
    ledger(rows, groups, new Set(byType.扩展), null).at(-1).expanded,
    false,
  );
  assert.match(preview(cell), /自动生成标题.*503/);
  assert.match(searchable(cell), /四格计划附件功能/);
  assert.match(searchable(cell), /generate_title/);
});

test("长思考切到工具准备时结束活跃状态，技能名称保留在调用明细", () => {
  const trace = createTraceStream();
  let seq = 0;
  const send = (id, kind, extra = {}) =>
    trace.receive({
      runId: "one",
      seq: ++seq,
      record: record(id, kind, 0, undefined, {
        state: "running",
        text: "",
        ...extra,
      }),
    });
  trace.start("one", "读书会");
  send("m", "message");
  const thinking = "长".repeat(25000);
  trace.receive({
    runId: "one",
    seq: ++seq,
    id: "m",
    thinkingDelta: thinking,
  });
  assert.equal(trace.thoughts()[0].active, true);
  assert.equal(trace.thoughts()[0].text, thinking);
  send("m", "message", { thinking, preparingTool: true });
  assert.equal(trace.thoughts()[0].active, undefined);
  send("m", "message", { thinking, state: "complete" });
  send("skill", "tool", { toolName: "skill", skillName: "office-docx" });
  assert.equal(trace.toolCalls().at(-1).skillName, "office-docx");
});

test("失败回复保留本轮公开思考和调用顺序，不带出工具参数", () => {
  const trace = createTraceStream();
  trace.start("one", "城市读书会");
  const records = [
    record("a", "message", 0, 1, { thinking: "整理执行单" }),
    record("b", "tool", 1, 2, { toolName: "run_skill", replyOffset: 5 }),
    record("c", "message", 2, 3, { thinking: "检查预算", state: "failed" }),
    record("d", "tool", 3, 4, {
      toolName: "run_skill",
      replyOffset: 9,
      state: "failed",
      text: 'Validation failed for tool "run_skill":\n  - commands[0]: expected at least 1 items\nReceived arguments: PRIVATE',
    }),
  ];
  records.forEach((item, index) =>
    trace.receive({ runId: "one", seq: index + 1, record: item }),
  );
  trace.finish("one", "failed");
  const failed = trace.failedReply("one");
  assert.deepEqual(failed.thinking, [
    { id: "a", text: "整理执行单", afterTools: 0 },
    { id: "c", text: "检查预算", afterTools: 1 },
  ]);
  assert.deepEqual(
    failed.toolCalls.map((c) => [c.state, c.replyOffset]),
    [
      ["complete", 5],
      ["failed", 9],
    ],
  );
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE/);
  trace.start("two", "另一轮");
  trace.finish("two", "failed");
  assert.equal(trace.failedReply("two"), undefined);
});

test("重新跟随会话时，轨迹快照和实时正文不重复追加", () => {
  const stream = createTraceStream();
  stream.start("a", "问题");
  const message = record("m", "message", 0, undefined, {
    text: "前半段",
    state: "running",
  });
  stream.restore({ seq: 4, records: [message] });
  stream.liveText("前半段");
  stream.liveText("前半段后半段");
  stream.restore({ seq: 3, records: [message] });
  assert.equal(stream.snapshot()[0].records.at(-1).text, "前半段后半段");
});
