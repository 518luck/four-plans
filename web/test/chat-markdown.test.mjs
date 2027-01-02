import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test, vi } from "vitest";
import { compiler } from "markdown-to-jsx/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { render as mount } from "@testing-library/react";
import ChatMarkdown, { revealText } from "../src/ChatMarkdown.tsx";
import { TurnUsage } from "../src/ChatUsage.tsx";
import { ReplyContent } from "../src/ChatToolSummary.tsx";

vi.mock("markdown-to-jsx/react", { spy: true });

function parseHtml(html) {
  return new DOMParser().parseFromString(html, "text/html");
}

function render(text, props) {
  return renderToStaticMarkup(createElement(ChatMarkdown, { text, ...props }));
}

test("聊天正文保留标题层次，表格可聚焦，其他预览沿用原排版", () => {
  const text =
    "# 主标题\n\n## 小节\n\n| 项目 | 数量 |\n| --- | ---: |\n| 计划 | 2 |";
  const reply = parseHtml(render(text, { prose: true }));
  assert.equal(
    reply.querySelector(".ai-chat-prose > h2")?.textContent,
    "主标题",
  );
  assert.equal(reply.querySelector(".ai-chat-prose > h3")?.textContent, "小节");
  assert.equal(
    reply.querySelector('[tabindex="0"] > table td')?.textContent,
    "计划",
  );
  const preview = parseHtml(render(text));
  assert.equal(preview.querySelector(".ai-chat-prose"), null);
  assert.equal(preview.querySelector("h1").textContent, "主标题");
});

test("追加一个字只编译最后一段，保存内容修正时也会更新前文", () => {
  const prefix = "这段已经结束。\n\n".repeat(80);
  const part = (text) =>
    createElement(ChatMarkdown, { prose: true, text, streaming: true });
  const view = mount(part(prefix + "现"));
  compiler.mockClear();
  view.rerender(part(prefix + "现在"));
  assert.deepEqual(
    compiler.mock.calls.map(([text]) => text),
    ["现在"],
  );
  view.rerender(part("内容已更正。\n\n现在"));
  assert.equal(view.container.querySelector("p").textContent, "内容已更正。");
});

test("页内链接能定位到同名的第二个标题", () => {
  const text = "[查看](#setup-1)\n\n# Setup\n\n# Setup";
  const doc = parseHtml(render(text, { prose: true }));
  const target = doc.querySelector("a").getAttribute("href");
  assert.equal(doc.querySelectorAll("h2").length, 2);
  assert.equal(target, "#setup-1");
  assert.equal(doc.querySelectorAll("h2")[1].id, target.slice(1));
});

test("换行标准化后新字淡入位置仍正确", () => {
  const prefix = "开头\r\n\r\n# Setup\r\n\r\n";
  const doc = parseHtml(
    render(prefix + "后面", {
      prose: true,
      streaming: true,
      additions: [{ start: prefix.length, time: 1 }],
    }),
  );
  assert.equal(doc.querySelector("h2#setup")?.textContent, "Setup");
  assert.equal(doc.querySelector(".ai-chat-addition")?.textContent, "后面");
});

test("长回复追加和完成时保留已读的代码位置，只让最后一段新增文字淡入", () => {
  const prefix = "开场。\n\n```ts\nrun()\n\nfinish()\n```\n\n## 小节\n\n";
  const part = (suffix, streaming = true) =>
    createElement(ChatMarkdown, {
      prose: true,
      text: prefix + suffix,
      streaming,
      additions: streaming
        ? [{ start: prefix.length + 2, time: 0 }]
        : undefined,
    });
  const view = mount(part("先做"));
  const code = view.container.querySelector("pre");
  code.scrollLeft = 45;
  view.rerender(part("先做**计划"));
  assert.equal(
    view.container.querySelector("strong .ai-chat-addition")?.textContent,
    "计划",
  );
  assert.equal(view.container.querySelectorAll(".ai-chat-addition").length, 1);
  assert.equal(view.container.querySelector("pre"), code);
  view.rerender(part("先做**计划**", false));
  assert.equal(view.container.querySelector("pre"), code);
  assert.equal(code.scrollLeft, 45);
  assert.equal(view.container.querySelector("strong").textContent, "计划");
  assert.equal(view.container.querySelector(".ai-chat-addition"), null);
});

test("流式分块保留跨段引用、缩进代码、列表与表格，原始 HTML 仅作文字", async () => {
  const text = await readFile(
    resolve(import.meta.dirname, "fixtures/markdown-syntax.md"),
    "utf8",
  );
  const doc = parseHtml(render(text, { prose: true }));
  assert.equal(
    doc.querySelector('a[href="https://example.test/reference"]')?.textContent,
    "引用链接",
  );
  assert.match(doc.querySelector("#note")?.textContent, /脚注说明/);
  assert.equal(doc.querySelector("li ul li")?.textContent, "嵌套项");
  assert.equal(doc.querySelectorAll("pre").length, 3);
  assert.equal(doc.querySelectorAll("table").length, 1);
  assert.equal(doc.querySelector("b"), null);
  assert.ok(doc.body.textContent.includes("<b>原文 HTML</b>"));
  for (const marker of ["--", "``", "~~"]) {
    const preview = parseHtml(
      render("开头\n\n" + marker, { prose: true, streaming: true }),
    );
    assert.equal(preview.body.textContent, "开头");
  }
});

test("回复底部同时显示 Token 和整轮总耗时，缺失的统计不补零", async () => {
  const label = (usage) =>
    parseHtml(renderToStaticMarkup(createElement(TurnUsage, { usage })))
      .querySelector("button")?.textContent;
  const turn = { totalTokens: 300 };
  const timing = { elapsedMs: 85999 };
  assert.equal(label({ turn, timing }), "300 tokens · 总耗时 1m25s");
  assert.equal(label({ timing: { elapsedMs: 0 } }), "总耗时 <1s");
  assert.equal(label({ turn }), "300 tokens");
  assert.equal(label({}), undefined);
});

test("同一正文位置按顺序穿插独立思考与工具，未播放到的步骤保持隐藏", async () => {
  const calls = [0, 0, 3].map((replyOffset, i) => ({
    id: "t" + i,
    toolName: "read",
    state: "complete",
    replyOffset,
  }));
  const thoughts = [0, 1, 2, 2, 3].map((afterTools, i) => ({
    id: "m" + i,
    text: "段" + i,
    afterTools,
  }));
  const rows = (text) => {
    const html = renderToStaticMarkup(
      createElement(ReplyContent, {
        text,
        calls,
        thoughts,
        streaming: true,
        renderThought: (step) =>
          createElement("span", { key: step.id }, step.text),
      }),
    );
    return Array.from(
      parseHtml(html).querySelectorAll(
        ".ai-chat-steps > *, .ai-chat-markdown",
      ),
      (el) => el.textContent,
    );
  };
  const first = ["段0", "读取附件", "段1", "读取附件", "段2", "段3"];
  assert.deepEqual(rows("开始"), [...first, "开始"]);
  assert.deepEqual(rows("开始。结果"), [
    ...first,
    "开始。",
    "读取附件",
    "段4",
    "结果",
  ]);
});

test("工具明细省略成功状态，保留执行中、失败和中断提示", async () => {
  const html = renderToStaticMarkup(
    createElement(ReplyContent, {
      text: "",
      streaming: true,
      thoughts: [{ id: "m", text: "整理", afterTools: 0 }],
      calls: ["complete", "running", "failed", "interrupted"].map((state) => ({
        id: state,
        state,
        toolName: "skill",
        skillName: "office-docx",
        replyOffset: 0,
      })),
    }),
  );
  const rows = parseHtml(html).querySelectorAll(".ai-chat-steps > *");
  assert.deepEqual(
    Array.from(rows, (row) => row.textContent),
    ["", "执行中", "失败", "已中断"].map(
      (state) => "加载技能 Word 文档" + state,
    ),
  );
});

test("运行技能只在传入技能名时显示运行技能，否则显示运行沙盒命令", () => {
  const html = renderToStaticMarkup(
    createElement(ReplyContent, {
      text: "",
      streaming: false,
      thoughts: [{ id: "m", text: "生成执行单", afterTools: 0 }],
      calls: [
        { id: "a", toolName: "run_skill", state: "complete", replyOffset: 0 },
        { id: "b", toolName: "run_skill", state: "complete", replyOffset: 0 },
        {
          id: "c",
          toolName: "run_skill",
          skillName: "office-docx",
          summary: "node build.js",
          state: "complete",
          replyOffset: 0,
        },
      ],
    }),
  );
  const document = parseHtml(html);
  assert.equal(
    document.querySelector("button").textContent,
    "运行沙盒命令 2 次 · 运行技能 1 次",
  );
  assert.deepEqual(
    Array.from(
      document.querySelectorAll(".ai-chat-steps > *"),
      (row) => row.textContent,
    ),
    ["运行沙盒命令", "运行沙盒命令", "运行技能 Word 文档 · node build.js"],
  );
});

test("运行沙盒命令在步骤展开时直接显示命令输出和截断提示", () => {
  const script =
    "fc-list :lang=zh family | sort -u | head -20; echo " + "x".repeat(220);
  const output = [
    "node",
    "written 11416",
    "[输出已截断：显示前 2000 字节 / 共 6001 字节；完整输出已保存为 command-output-1.log，可在后续 run_skill 中用 inputs 读取]",
  ].join("\n");
  const html = renderToStaticMarkup(
    createElement(ReplyContent, {
      text: "",
      streaming: false,
      thoughts: [{ id: "m", text: "生成执行单", afterTools: 0 }],
      calls: [
        {
          id: "a",
          toolName: "run_skill",
          skillName: "office-docx",
          summary: "node build.js",
          state: "failed",
          replyOffset: 0,
          output,
          commands: [["bash", "-lc", script]],
        },
        {
          id: "b",
          toolName: "read",
          state: "complete",
          replyOffset: 0,
          output: "不应显示的其他工具输出",
        },
      ],
    }),
  );
  const document = parseHtml(html);
  const terminal = document.querySelector(".ai-chat-terminal");
  assert.equal(terminal.getAttribute("data-status"), "error");
  assert.equal(
    terminal.querySelector(".ai-chat-terminal-prompt").textContent,
    "workspace",
  );
  const command = terminal.querySelector(".ai-chat-terminal-command code");
  assert.equal(command.textContent, script);
  const copy = terminal.querySelector(".ai-chat-terminal-copy");
  assert.equal(copy.textContent, "复制");
  assert.equal(copy.getAttribute("aria-label"), "复制命令输出");
  const blocks = document.querySelectorAll(".ai-chat-terminal-output");
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].getAttribute("aria-label"), "命令输出");
  assert.equal(blocks[0].textContent, output);
  const rows = document.querySelectorAll(".ai-chat-steps > *");
  assert.equal(rows.length, 2);
  assert.match(rows[0].textContent, /运行技能 Word 文档 · node build\.js失败/);
  assert.match(rows[0].textContent, /written 11416/);
  assert.doesNotMatch(rows[1].textContent, /不应显示的其他工具输出/);
});

test("工具摘要使用调用记录里的显示名、参数摘要与技能名，未知工具保留原名", () => {
  const html = renderToStaticMarkup(
    createElement(ReplyContent, {
      text: "",
      streaming: false,
      thoughts: [{ id: "m", text: "整理", afterTools: 0 }],
      calls: [
        {
          id: "a",
          toolName: "read_history",
          label: "查历史",
          summary: "搬家",
          state: "complete",
          replyOffset: 0,
        },
        {
          id: "b",
          toolName: "skill",
          label: "加载技能",
          skillName: "four-plans",
          summary: "references/plans.md",
          state: "complete",
          replyOffset: 0,
        },
        {
          id: "c",
          toolName: "mcp__github__search_issues",
          label: "GitHub · 搜索议题",
          summary: "城市读书会",
          state: "complete",
          replyOffset: 0,
        },
        {
          id: "d",
          toolName: "custom_tool",
          state: "complete",
          replyOffset: 0,
        },
      ],
    }),
  );
  const document = parseHtml(html);
  assert.equal(
    document.querySelector("button").textContent,
    "查历史 1 次 · 加载技能 1 次 · GitHub · 搜索议题 1 次 · 工具调用 · custom_tool 1 次",
  );
  assert.deepEqual(
    Array.from(
      document.querySelectorAll(".ai-chat-steps > *"),
      (row) => row.textContent,
    ),
    [
      "查历史 · 搬家",
      "加载技能 四格计划 · references/plans.md",
      "GitHub · 搜索议题 · 城市读书会",
      "工具调用 · custom_tool",
    ],
  );
});

test("失败原因只接在最后一段思考或正文之后，无步骤和收起工具时也可见", async () => {
  const error = "服务重启，生成已中断";
  const calls = [
    { id: "a", toolName: "run_skill", state: "complete", replyOffset: 0 },
  ];
  const thoughts = [{ id: "b", text: "最后一步", afterTools: 1 }];
  const renderReply = (props) =>
    parseHtml(
      renderToStaticMarkup(
        createElement(ReplyContent, {
          text: "",
          streaming: false,
          error,
          renderThought: (step) =>
            createElement("span", { key: step.id }, step.text),
          ...props,
        }),
      ),
    );
  const grouped = renderReply({ calls, thoughts });
  const last = grouped.querySelector(".ai-chat-steps > :last-child");
  assert.equal(last.textContent, error);
  assert.equal(last.previousElementSibling.textContent, "最后一步");
  const thoughtOnly = renderReply({
    thoughts: [{ id: "m", text: "思考过程", afterTools: 0 }],
  });
  assert.equal(
    thoughtOnly.querySelector('[role="alert"]').previousElementSibling
      .textContent,
    "思考过程",
  );
  for (const props of [{}, { calls }, { calls, thoughts, text: "部分正文" }]) {
    const doc = renderReply(props);
    assert.equal(doc.querySelectorAll('[role="alert"]').length, 1);
    const reason = doc.querySelector('[role="alert"]');
    assert.equal(reason.textContent, error);
    assert.equal(
      reason.closest('[data-slot="trace-collapsible-content"]'),
      null,
    );
    if (props.text)
      assert.equal(reason.previousElementSibling.textContent, props.text);
  }
});

test("工具摘要跟随正文播放，连续调用合并，新的正文隔开下一组", async () => {
  const first = "我先看看。";
  const second = "再搜一下。";
  const offset = first.length + second.length;
  const calls = [
    { id: "a", toolName: "read", state: "complete", replyOffset: first.length },
    { id: "b", toolName: "read", state: "complete", replyOffset: first.length },
    { id: "c", toolName: "grep", state: "failed", replyOffset: first.length },
    {
      id: "d",
      toolName: "mcp__weather__query",
      state: "running",
      replyOffset: offset,
    },
  ];
  const body = (text, additions) =>
    parseHtml(
      renderToStaticMarkup(
        createElement(ReplyContent, {
          text,
          calls,
          streaming: true,
          additions,
        }),
      ),
    );
  assert.equal(body("我先").querySelector("button"), null);
  assert.equal(body(first).querySelectorAll("button").length, 1);
  const reply = body(first + second + "**已找到**", [
    { start: 2, time: 0 },
    { start: offset, time: 50 },
  ]);
  const text = Array.from(
    reply.querySelectorAll(".ai-chat-markdown, button"),
    (el) => el.textContent,
  );
  assert.deepEqual(text, [
    first,
    "读取附件 2 次 · 搜索附件 1 次 · 1 次失败",
    second,
    "调用 MCP 工具 1 次 · 执行中",
    "已找到",
  ]);
  assert.equal(
    reply.querySelector("strong .ai-chat-addition").textContent,
    "已找到",
  );
  assert.equal(
    reply.querySelector("button").getAttribute("aria-expanded"),
    "false",
  );
});

test("chat Markdown renders the syntax sample and keeps raw HTML as text", async () => {
  const text = await readFile(
    resolve(import.meta.dirname, "fixtures/markdown-syntax.md"),
    "utf8",
  );
  const html = render(text);

  assert.match(html, /<h[1-6][^>]*>Markdown 语法样例<\/h[1-6]>/);
  assert.match(html, /<h[1-6][^>]*>下划线式标题<\/h[1-6]>/);
  assert.match(html, /<strong>粗体<\/strong>、<em>斜体<\/em>/);
  assert.match(
    html,
    /<del>删除线<\/del>、<code>inline\(\)<\/code> 和 \*转义星号\*/,
  );
  assert.match(html, /<li>第一项<ul><li>嵌套项<\/li><\/ul><\/li>/);
  assert.match(html, /<ol start="3"><li>从三开始<\/li><li>第四项<\/li><\/ol>/);
  assert.match(html, /type="checkbox" checked=""\/> 已完成/);
  assert.match(html, /type="checkbox"\/> 未完成/);
  assert.match(html, /第一行后有硬换行。<br\/>这一行紧接上一行。/);
  assert.match(html, /<blockquote><p>一级引用<\/p><blockquote><p>嵌套引用/);
  assert.match(html, /<hr\/>/);
  assert.match(
    html,
    /<a href="https:\/\/example\.test\/plans" title="计划链接">查看计划<\/a>/,
  );
  assert.match(
    html,
    /<a href="https:\/\/example\.test\/reference">引用链接<\/a>/,
  );
  assert.match(
    html,
    /<a href="https:\/\/example\.test\/auto">https:\/\/example\.test\/auto<\/a>/,
  );
  assert.match(
    html,
    /<a href="https:\/\/example\.test\/autolink">https:\/\/example\.test\/autolink<\/a>/,
  );
  assert.match(
    html,
    /<div>ts<\/div><pre[^>]*><code[^>]*>const day = 1;<\/code>/,
  );
  assert.match(html, /<div>text<\/div><pre[^>]*><code[^>]*>波浪线围栏<\/code>/);
  assert.match(html, /<pre[^>]*><code>缩进代码<\/code>/);
  assert.match(
    html,
    /<table><thead><tr><th[^>]*>项目<\/th><th style="text-align:right">数量<\/th>/,
  );
  assert.match(
    html,
    /<img(?=[^>]*alt="示例图")(?=[^>]*src="\/favicon\.svg")[^>]*>/,
  );
  assert.match(html, /<a href="#note"><sup>note<\/sup><\/a>/);
  assert.match(html, /id="note">note: 脚注说明。/);
  assert.match(html, /&lt;b&gt;原文 HTML&lt;\/b&gt;/);
  const lastFrame = render(text, {
    additions: [
      { start: 0, time: 0 },
      { start: 4, time: 16 },
    ],
  });
  assert.equal(lastFrame.replace(/<\/?span\b[^>]*>/g, ""), html);
});

test("incomplete Chinese emphasis, links and code do not flash their delimiters", () => {
  const preview = (text) => render(text, { streaming: true });
  const text = "先挑一件**十分钟内**能完成的小事。";
  for (let end = 1; end <= text.length; end++) {
    const prefix = text.slice(0, end);
    const html = preview(prefix);
    assert.equal(html.replace(/<[^>]+>/g, ""), prefix.replaceAll("*", ""));
  }
  assert.match(preview("先挑一件**十分钟"), /<strong>十分钟<\/strong>/);
  assert.doesNotMatch(preview("看[计划](https://exam"), /<a |https|\[/);
  assert.match(preview("运行 `slice("), /<code>slice\(<\/code>/);
  assert.doesNotMatch(preview("示例\n\n```ts\nfoo()\n``"), /`/);
  assert.doesNotMatch(preview("| 计划 | 时间 |\n| --- |"), /\||---/);
  assert.match(render("保留 *"), /保留 \*/);
});

test("only the new part of a reply fades, preserving Markdown and escaped HTML", () => {
  const text = "完成。\n\n**完成。**\n\n```ts\nrun()\n```\n\n<b>原文</b>";
  const html = render(text, {
    streaming: true,
    additions: [{ start: text.indexOf("**"), time: 0 }],
  });
  assert.match(html, /<p>完成。<\/p>/);
  assert.match(
    html,
    /<strong><span class="ai-chat-addition"[^>]*>完成。<\/span>/,
  );
  assert.match(html, /<code[^>]*><span [^>]*>run\(\)<\/span>/);
  assert.match(html, /&lt;b&gt;原文&lt;\/b&gt;/);
  assert.doesNotMatch(render(text), /ai-chat-addition/);
});

test("thinking keeps plain text and fades only the newest characters", () => {
  const previous = "## 思考\n**保留原文**\n";
  const text = previous + "<br>👩🏽‍💻";
  const html = renderToStaticMarkup(
    revealText(text, [
      { start: previous.length, time: 0 },
      { start: previous.length + 4, time: 16 },
    ]),
  );
  assert.ok(html.startsWith(previous));
  assert.equal(html.match(/class="ai-chat-addition"/g).length, 2);
  assert.equal(html.replace(/<[^>]+>/g, ""), previous + "&lt;br&gt;👩🏽‍💻");
  assert.equal(revealText(text), text);
});
