import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { parseHTML } from "linkedom";

let vite;
let ChatMarkdown;
let revealText;
before(async () => {
  vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  ({ default: ChatMarkdown, revealText } = await vite.ssrLoadModule(
    "/src/ChatMarkdown.tsx",
  ));
});
after(() => vite?.close());

function render(text, props) {
  return renderToStaticMarkup(createElement(ChatMarkdown, { text, ...props }));
}

test("回复底部同时显示 Token 和整轮总耗时，缺失的统计不补零", async () => {
  const { TurnUsage } = await vite.ssrLoadModule("/src/ChatUsage.tsx");
  const label = (usage) =>
    parseHTML(
      renderToStaticMarkup(createElement(TurnUsage, { usage })),
    ).document.querySelector("button")?.textContent;
  const turn = { totalTokens: 300 };
  const timing = { elapsedMs: 85999 };
  assert.equal(label({ turn, timing }), "300 tokens · 总耗时 1m25s");
  assert.equal(label({ timing: { elapsedMs: 0 } }), "总耗时 <1s");
  assert.equal(label({ turn }), "300 tokens");
  assert.equal(label({}), undefined);
});

test("同一正文位置按顺序穿插独立思考与工具，未播放到的步骤保持隐藏", async () => {
  const { ReplyContent } = await vite.ssrLoadModule("/src/ChatToolSummary.tsx");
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
      parseHTML(html).document.querySelectorAll(
        ".ai-chat-steps > *, .ai-chat-markdown",
      ),
      (el) => el.querySelector("code")?.textContent ?? el.textContent,
    );
  };
  const first = ["段0", "read", "段1", "read", "段2", "段3"];
  assert.deepEqual(rows("开始"), [...first, "开始"]);
  assert.deepEqual(rows("开始。结果"), [
    ...first,
    "开始。",
    "read",
    "段4",
    "结果",
  ]);
});

test("工具明细省略成功状态，保留执行中、失败和中断提示", async () => {
  const { ReplyContent } = await vite.ssrLoadModule("/src/ChatToolSummary.tsx");
  const html = renderToStaticMarkup(
    createElement(ReplyContent, {
      text: "",
      streaming: true,
      thoughts: [{ id: "m", text: "整理", afterTools: 0 }],
      calls: ["complete", "running", "failed", "interrupted"].map((state) => ({
        id: state,
        state,
        toolName: "load_skill",
        skillName: "office-docx",
        replyOffset: 0,
      })),
    }),
  );
  const rows = parseHTML(html).document.querySelectorAll(".ai-chat-steps > *");
  assert.deepEqual(
    Array.from(rows, (row) => row.textContent),
    ["", "执行中", "失败", "已中断"].map(
      (state) => "加载技能 Word 文档" + state,
    ),
  );
});

test("失败原因只接在最后一段思考或正文之后，无步骤和收起工具时也可见", async () => {
  const { ReplyContent } = await vite.ssrLoadModule("/src/ChatToolSummary.tsx");
  const error = "服务重启，生成已中断";
  const calls = [
    { id: "a", toolName: "run_skill", state: "complete", replyOffset: 0 },
  ];
  const thoughts = [{ id: "b", text: "最后一步", afterTools: 1 }];
  const renderReply = (props) =>
    parseHTML(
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
    ).document;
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
  const { ReplyContent } = await vite.ssrLoadModule("/src/ChatToolSummary.tsx");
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
    parseHTML(
      renderToStaticMarkup(
        createElement(ReplyContent, {
          text,
          calls,
          streaming: true,
          additions,
        }),
      ),
    ).document;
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
    new URL("./fixtures/markdown-syntax.md", import.meta.url),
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
