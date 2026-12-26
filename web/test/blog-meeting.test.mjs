import assert from "node:assert/strict";
import test from "node:test";
import {
  Editor,
  defaultValueCtx,
  editorStateCtx,
  preserveSourceCtx,
} from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown, parseMarkdown } from "@milkdown/kit/utils";
import { meetingDecorations } from "../src/meetingDecorations.ts";

const table = [
  "| 概念 | 它解决什么问题 | 在这次会议里 |",
  "| --- | --- | --- |",
  "| Tool（工具） | 做什么 | 搜索笔记 |",
  "| Rule（规则） | 遵守什么 | 区分提议和决定 |",
  "| Skills（技能） | 怎么做 | 整理纪要 |",
  "| MCP（模型上下文协议） | 怎么接入 | 连接笔记服务 |",
].join("\n");
const text = "会议纪要\n\n" + table + "\n\n## 第一章\n";

test("会议模拟跟随对照表移动，不进入文章正文", async (t) => {
  const editor = await Editor.make()
    .enableView(false)
    .config((ctx) => {
      ctx.set(defaultValueCtx, text);
      ctx.set(preserveSourceCtx, true);
    })
    .use(commonmark)
    .use(gfm)
    .create();
  t.after(() => editor.destroy());
  const decorate = meetingDecorations(() => {});
  const state = editor.action((ctx) => ctx.get(editorStateCtx));
  const widgets = decorate(state).find();
  assert.equal(widgets.length, 1);
  assert.equal(widgets[0].from, state.doc.firstChild.nodeSize);
  assert.equal(widgets[0].from, widgets[0].to);
  assert.equal(editor.action(getMarkdown()), text);

  const next = state.apply(state.tr.insertText("示例", 1));
  assert.equal(decorate(next).find()[0].from, widgets[0].from + 2);
  editor.action((ctx) => ctx.set(editorStateCtx, next));
  assert.equal(editor.action(getMarkdown()), "示例" + text);

  for (const source of [
    text.replace("会议里", "项目里"),
    text.replace("Skills", "SkillsExtra"),
    "```md\n" + table + "\n```",
    table.replaceAll(/^/gm, "> "),
  ]) {
    const parsed = editor.action(parseMarkdown(source));
    assert.equal(decorate(parsed), null);
  }
});
