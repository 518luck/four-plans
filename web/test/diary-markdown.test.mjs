import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import {
  Editor,
  defaultValueCtx,
  editorStateCtx,
  preserveSourceCtx,
  remarkCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown, parseMarkdown } from "@milkdown/kit/utils";
import { configureDiaryMarkdown } from "../src/diaryMarkdownHtml.ts";
import {
  hasJoinedDiaryReference,
  readDiaryMarkdownPaste,
} from "../src/diaryMarkdownPaste.ts";

const markdown = `下划线标题
============

这一段可以编辑。

__粗体__ 与 _斜体_。

- 横线列表

[引用链接][ref] 和脚注[^note]。

[ref]: <https://example.com> "链接标题"

[^note]: 脚注正文。

键盘 <kbd>**Enter**</kbd>，上标 x<sup>2</sup>，下标 H<sub>2</sub>O。

<details>
<summary>详情</summary>

折叠里有 **粗体**。

</details>

这段含有 <span>**原文**</span>。

<!-- 保留这条注释。 -->
`;

async function createEditor(input = markdown) {
  const editor = Editor.make()
    .enableView(false)
    .config((ctx) => {
      ctx.set(defaultValueCtx, input);
      ctx.set(preserveSourceCtx, true);
    })
    .use(commonmark)
    .use(gfm);
  await configureDiaryMarkdown(editor);
  return editor.create();
}

test("diary previews render empty paragraphs and line breaks while keeping code and other HTML literal", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { DiaryPreview } = await vite.ssrLoadModule("/src/DiaryGallery.tsx");
  const content = [
    "# 标题",
    "<br />",
    "## 小标题",
    "<br />",
    "第一行<br>第二行<br/>第三行",
    "`<br />`",
    "```\n<br />\n```",
    '<br class="example">',
    "![图片](https://example.test/photo) [链接](https://example.test)",
  ].join("\n\n");
  const html = renderToStaticMarkup(createElement(DiaryPreview, { content }));
  assert.match(
    html,
    /<h1[^>]*>标题<\/h1><p><br\/><\/p><h2[^>]*>小标题<\/h2><p><br\/><\/p>/,
  );
  assert.match(html, /第一行<br\/>第二行<br\/>第三行/);
  assert.equal(html.match(/&lt;br \/&gt;/g)?.length, 2);
  assert.match(html, /&lt;br class=/);
  assert.match(html, /图片 链接/);
  assert.doesNotMatch(html, /<img|<a\b/);
});

test("diary keeps the rest of the Markdown when a paragraph is edited", async (t) => {
  const editor = await createEditor();
  t.after(() => editor.destroy());
  assert.equal(editor.action(getMarkdown()), markdown);

  editor.action((ctx) => {
    const state = ctx.get(editorStateCtx);
    const position = state.doc.firstChild.nodeSize + 1;
    ctx.set(
      editorStateCtx,
      state.apply(state.tr.insertText("修改：", position)),
    );
  });
  assert.equal(
    editor.action(getMarkdown()),
    markdown.replace("这一段可以编辑。", "修改：这一段可以编辑。"),
  );
});

test("diary keeps the fold body editable and serializes other HTML as local source", async (t) => {
  const editor = await createEditor();
  t.after(() => editor.destroy());
  const doc = editor.action(parseMarkdown(markdown)).doc;
  const blocks = Array.from({ length: doc.childCount }, (_, index) =>
    doc.child(index),
  );
  const details = blocks.find((block) => block.type.name === "diaryDetails");
  assert.equal(details.firstChild.textContent, "详情");
  assert.equal(details.lastChild.textContent, "折叠里有 粗体。");
  assert.deepEqual(
    blocks
      .filter((block) => block.type.name === "diaryHtmlBlock")
      .map((block) => block.attrs.value),
    ["这段含有 <span>**原文**</span>。", "<!-- 保留这条注释。 -->"],
  );
  const serialized = editor.action((ctx) => ctx.get(serializerCtx)(doc));
  assert.match(serialized, /<kbd>\*\*Enter\*\*<\/kbd>/);
  assert.match(
    serialized,
    /<details>\s*<summary>详情<\/summary>\s*折叠里有 \*\*粗体\*\*。\s*<\/details>/,
  );
});

test("folded Markdown can use link and image definitions from the rest of the diary", async (t) => {
  const source = `开头。

<details>
<summary>详情</summary>
折叠里的 [链接][ref] 与 ![示例][photo]。
</details>

[ref]: https://example.com/link
[photo]: https://example.com/photo.png
`;
  const editor = await createEditor(source);
  t.after(() => editor.destroy());
  const insertBefore = (text, prefix) => {
    editor.action((ctx) => {
      const state = ctx.get(editorStateCtx);
      let position;
      state.doc.descendants((node, pos) => {
        if (node.isText && node.text?.startsWith(text)) position = pos;
      });
      assert.notEqual(position, undefined);
      ctx.set(
        editorStateCtx,
        state.apply(state.tr.insertText(prefix, position)),
      );
    });
  };

  insertBefore("开头", "修改：");
  assert.equal(
    editor.action(getMarkdown()),
    source.replace("开头", "修改：开头"),
  );
  insertBefore("折叠里的", "修改：");
  assert.match(
    editor.action(getMarkdown()),
    /修改：折叠里的 \[链接\]\(https:\/\/example\.com\/link\) 与 !\[示例\]\(https:\/\/example\.com\/photo\.png\)。/,
  );
});

test("diary renders GitHub alerts and keeps their Markdown syntax when edited", async (t) => {
  const kinds = ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"];
  const source = [
    ...kinds.map((kind) => `> [!${kind}]\n> ${kind} 的 **正文**。`),
    "> 普通引用。",
    "> \\[!NOTE]\n> 转义的标记。",
    "> [!NOTE] 与正文同一行。",
    "",
  ].join("\n\n");
  const editor = await createEditor(source);
  t.after(() => editor.destroy());
  assert.equal(editor.action(getMarkdown()), source);

  editor.action((ctx) => {
    const state = ctx.get(editorStateCtx);
    assert.deepEqual(
      state.doc.content.content.map((block) => block.type.name),
      [
        ...kinds.map(() => "diaryAlert"),
        "blockquote",
        "blockquote",
        "blockquote",
      ],
    );
    assert.deepEqual(
      state.doc.content.content
        .slice(0, kinds.length)
        .map((block) => block.attrs.kind),
      kinds,
    );
    assert.equal(state.doc.firstChild.firstChild.firstChild.text, "NOTE 的 ");
    ctx.set(editorStateCtx, state.apply(state.tr.insertText("编辑过的 ", 2)));
  });

  assert.equal(
    editor.action(getMarkdown()),
    source.replace("NOTE 的", "编辑过的 NOTE 的"),
  );
});

test("diary clipboard keeps blank lines and reference definitions in Markdown", () => {
  const clipboard = (formats) => ({ getData: (type) => formats[type] ?? "" });

  assert.equal(
    readDiaryMarkdownPaste(clipboard({ "text/plain": markdown })),
    markdown,
  );
  assert.equal(
    readDiaryMarkdownPaste(
      clipboard({
        "text/markdown": markdown,
        "text/plain": "只复制到了显示文字",
        "text/html": "<p>只复制到了显示文字</p>",
      }),
    ),
    markdown,
  );
  assert.equal(
    readDiaryMarkdownPaste(
      clipboard({
        "text/plain": markdown,
        "text/html": "<p>带样式的文字</p>",
      }),
    ),
    undefined,
  );
  assert.equal(
    readDiaryMarkdownPaste(
      clipboard({
        "text/plain": "const a = 1;\n\nconst b = 2;",
        "vscode-editor-data": '{"mode":"javascript"}',
      }),
    ),
    undefined,
  );
});

test("diary flags reference definitions joined to a list paragraph", async (t) => {
  const editor = await createEditor();
  t.after(() => editor.destroy());
  const parse = (value) =>
    editor.action((ctx) => ctx.get(remarkCtx).parse(value));
  const definition = '[ref]: https://example.com/ "链接标题"';
  const compact = `- [测试链接][ref]\n${definition}\n`;

  assert.equal(hasJoinedDiaryReference(compact, parse), true);
  assert.equal(
    hasJoinedDiaryReference(compact.replace("\n", "\n\n"), parse),
    false,
  );
  assert.equal(
    hasJoinedDiaryReference(`\`\`\`md\n${compact}\`\`\`\n`, parse),
    false,
  );
});
