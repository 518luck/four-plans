import type { MarkdownNode } from "@milkdown/kit/transformer";
import { $nodeSchema, $remark } from "@milkdown/kit/utils";

const alertLabels = {
  NOTE: "备注",
  TIP: "提示",
  IMPORTANT: "重要",
  WARNING: "警告",
  CAUTION: "注意",
};
type AlertKind = keyof typeof alertLabels;

const alertMarker =
  /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n|$)/;

function readAlert(block: MarkdownNode, source: string) {
  const body = block.children;
  const paragraph = body?.[0];
  const inlines = paragraph?.children;
  const text = inlines?.[0];
  const position = paragraph?.position;
  const start = position?.start;
  if (
    block.type !== "blockquote" ||
    !body ||
    paragraph?.type !== "paragraph" ||
    !inlines ||
    text?.type !== "text" ||
    typeof text.value !== "string" ||
    !position ||
    start?.offset === undefined
  ) {
    return;
  }

  const rawMarker = alertMarker.exec(source.slice(start.offset));
  const parsedMarker = alertMarker.exec(text.value);
  if (!rawMarker || !parsedMarker || rawMarker[1] !== parsedMarker[1]) return;

  text.value = text.value.slice(parsedMarker[0].length);
  if (!text.value) inlines.splice(0, inlines[1]?.type === "break" ? 2 : 1);

  if (inlines.length) {
    // The soft-break transform can replace text nodes without keeping positions.
    const startOfLine = start.offset + rawMarker[0].length;
    const prefix = /^(?: {0,3}>[ \t]*)?[ \t]*/.exec(
      source.slice(startOfLine),
    )![0];
    const firstBody = inlines[0];
    const bodyStart = {
      offset: startOfLine + prefix.length,
      line: start.line + 1,
      column: prefix.length + 1,
    };
    if (firstBody === text && text.position) text.position.start = bodyStart;
    position.start = firstBody.position?.start ?? bodyStart;
  } else {
    body.shift();
  }

  block.type = "diaryAlert";
  block.kind = rawMarker[1];
}

export const diaryAlertRemark = $remark(
  "diaryAlert",
  () =>
    function () {
      const extensions = this.data("toMarkdownExtensions") ?? [];
      type Extension = (typeof extensions)[number];
      type Handler = NonNullable<
        NonNullable<Extension["handlers"]>["paragraph"]
      >;
      const handlers: Record<string, Handler> = {
        diaryAlertMarker: (node) => String((node as MarkdownNode).value),
      };
      this.data("toMarkdownExtensions", [
        ...extensions,
        {
          handlers,
          join: [
            (left) =>
              (left as MarkdownNode).type === "diaryAlertMarker"
                ? 0
                : undefined,
          ],
        },
      ]);
      return (tree, file) => {
        const source = String(file.value);
        for (const block of (tree as MarkdownNode).children ?? []) {
          readAlert(block, source);
        }
      };
    },
);

export const diaryAlert = $nodeSchema("diaryAlert", () => ({
  group: "block",
  content: "block+",
  defining: true,
  attrs: { kind: { default: "NOTE", validate: "string" } },
  parseDOM: [
    {
      tag: "div[data-diary-alert]",
      contentElement: "[data-diary-alert-body]",
      getAttrs: (element) => {
        const kind = element.getAttribute("data-diary-alert");
        return kind && Object.hasOwn(alertLabels, kind) ? { kind } : false;
      },
    },
  ],
  toDOM: (node) => [
    "div",
    { "data-diary-alert": node.attrs.kind },
    [
      "div",
      { "data-diary-alert-title": "", contenteditable: "false" },
      alertLabels[node.attrs.kind as AlertKind],
    ],
    ["div", { "data-diary-alert-body": "" }, 0],
  ],
  parseMarkdown: {
    match: (node) => node.type === "diaryAlert",
    runner: (state, node, type) => {
      state.openNode(type, { kind: node.kind }).next(node.children).closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "diaryAlert",
    runner: (state, node) => {
      state
        .openNode("blockquote")
        .addNode("diaryAlertMarker", undefined, `[!${node.attrs.kind}]`)
        .next(node.content)
        .closeNode();
    },
  },
}));
