import type { Editor } from "@milkdown/kit/core";
import {
  remarkHtmlTransformer,
  remarkInlineLinkPlugin,
  remarkUnsupportedPlugin,
} from "@milkdown/kit/preset/commonmark";
import type { MarkdownNode } from "@milkdown/kit/transformer";
import { $markSchema, $nodeSchema, $remark, $view } from "@milkdown/kit/utils";
import { diaryAlert, diaryAlertRemark } from "./diaryMarkdownAlert.ts";

const inlineTags = ["kbd", "sup", "sub", "mark"] as const;
type InlineTag = (typeof inlineTags)[number];
type ParseFragment = (
  value: string,
  referencePosition?: MarkdownNode["position"],
) => MarkdownNode[];

const blockParents = new Set([
  "root",
  "blockquote",
  "listItem",
  "footnoteDefinition",
  "diaryAlert",
  "diaryDetails",
]);
const detailsOpen =
  /^<details(\s+open(?:\s*=\s*(?:"(?:open)?"|'(?:open)?'|open))?)?\s*>/i;
const summaryTag = /^\s*<summary\s*>([\s\S]*?)<\/summary\s*>/i;

function htmlValue(node: MarkdownNode | undefined): string | undefined {
  return node?.type === "html" && typeof node.value === "string"
    ? node.value
    : undefined;
}

function referenceDefinitions(node: MarkdownNode): MarkdownNode[] {
  if (node.type === "definition") return [node];
  return node.children?.flatMap(referenceDefinitions) ?? [];
}

function setFragmentPositions(
  node: MarkdownNode,
  referencePosition: MarkdownNode["position"],
) {
  // References belong to the original HTML block for source preservation.
  // Other positions are relative to the fragment and cannot index the source.
  if (node.type === "linkReference" || node.type === "imageReference")
    node.position = referencePosition;
  else delete node.position;
  node.children?.forEach((child) =>
    setFragmentPositions(child, referencePosition),
  );
}

function readSummary(value: string, parse: ParseFragment): MarkdownNode[] {
  const summary = summaryTag.exec(value);
  if (!summary) return parse(value);
  // A summary is a single line of inline Markdown, even when it was
  // indented or split across several lines in the original HTML.
  const label = parse(summary[1].trim().replace(/\s*\n\s*/g, " "));
  const content =
    label[0]?.type === "paragraph"
      ? label[0].children
      : [{ type: "text", value: summary[1].trim() }];
  return [
    { type: "diarySummary", children: content },
    ...parse(value.slice(summary[0].length)),
  ];
}

function readDetails(
  children: MarkdownNode[],
  start: number,
  parse: ParseFragment,
) {
  const opening = children[start];
  const first = htmlValue(opening);
  const match = first && detailsOpen.exec(first);
  if (!match) return;

  const afterOpening = first.slice(match[0].length);
  let depth = 1;
  for (let index = start; index < children.length; index++) {
    const node = children[index];
    const value = index === start ? afterOpening : htmlValue(node);
    if (value === undefined) continue;
    for (const boundary of value.matchAll(
      /<!--[\s\S]*?-->|<\/?details\b[^<>]*>/gi,
    )) {
      if (boundary[0].startsWith("<!--")) continue;
      if (!/^<\/details\s*>$/i.test(boundary[0])) {
        depth++;
        continue;
      }
      if (--depth !== 0) continue;
      const beforeClose = value.slice(0, boundary.index);
      const inner =
        index === start
          ? readSummary(beforeClose, parse)
          : [
              ...readSummary(afterOpening, parse),
              ...children.slice(start + 1, index),
              ...parse(beforeClose),
            ];
      // CommonMark may put a separated <summary> in its own HTML node.
      const separateSummary = htmlValue(inner[0]);
      if (separateSummary && summaryTag.test(separateSummary)) {
        inner.splice(0, 1, ...readSummary(separateSummary, parse));
      }

      const afterClosing = value.slice(boundary.index + boundary[0].length);
      const position =
        opening.position && node.position && !afterClosing.trim()
          ? { start: opening.position.start, end: node.position.end }
          : undefined;
      children.splice(
        start,
        index - start + 1,
        {
          type: "diaryDetails",
          open: Boolean(match[1]),
          children: inner,
          position,
        },
        ...parse(afterClosing),
      );
      return;
    }
  }
}

function closingTagIndex(
  children: MarkdownNode[],
  start: number,
  tag: InlineTag,
) {
  const open = new RegExp(`^<${tag}\\s*>$`, "i");
  const close = new RegExp(`^</${tag}\\s*>$`, "i");
  let depth = 1;
  for (let index = start + 1; index < children.length; index++) {
    const value = htmlValue(children[index]);
    if (value === undefined) continue;
    if (open.test(value)) depth++;
    if (close.test(value) && --depth === 0) return index;
  }
  return -1;
}

function convertHtml(
  parent: MarkdownNode,
  parse: ParseFragment,
  source: string,
  referencePosition = parent.position,
) {
  const children = parent.children;
  if (!children) return;
  for (let index = 0; index < children.length; index++) {
    const node = children[index];
    const html = htmlValue(node);
    if (html !== undefined) {
      if (blockParents.has(parent.type)) {
        readDetails(children, index, (value) =>
          parse(value, node.position ?? referencePosition),
        );
        if (children[index] === node) node.type = "diaryHtmlBlock";
      } else if (/^<br\s*\/?>$/i.test(html)) {
        node.type = "break";
      } else {
        const tag = inlineTags.find((tag) =>
          new RegExp(`^<${tag}\\s*>$`, "i").test(html),
        );
        if (tag) {
          const close = closingTagIndex(children, index, tag);
          if (close !== -1) {
            children.splice(index, close - index + 1, {
              type: `diary-${tag}`,
              children: children.slice(index + 1, close),
            });
          }
        }
      }
    }
    const child = children[index];
    convertHtml(child, parse, source, child.position ?? referencePosition);
  }

  if (
    parent.type === "paragraph" &&
    children.some((node) => htmlValue(node) !== undefined)
  ) {
    const start = parent.position?.start.offset;
    const end = parent.position?.end.offset;
    if (start !== undefined && end !== undefined) {
      parent.type = "diaryHtmlBlock";
      parent.value = source.slice(start, end);
      delete parent.children;
    }
  }
}

const diaryHtmlRemark = $remark(
  "diaryHtml",
  () =>
    function () {
      const extensions = this.data("toMarkdownExtensions") ?? [];
      type Options = (typeof extensions)[number];
      type Handler = NonNullable<NonNullable<Options["handlers"]>["paragraph"]>;
      const handlers: Record<string, Handler> = {
        diaryInlineHtml(node, _, state, info) {
          const tag =
            inlineTags.find((tag) => tag === (node as MarkdownNode).tag) ??
            "kbd";
          const exit = state.enter("phrasing");
          const content = state.containerPhrasing(node, {
            ...info,
            before: ">",
            after: "<",
          });
          exit();
          return `<${tag}>${content}</${tag}>`;
        },
        diarySummary(node, _, state, info) {
          const exit = state.enter("phrasing");
          const label = state.containerPhrasing(node, {
            ...info,
            before: ">",
            after: "<",
          });
          exit();
          return `<summary>${label}</summary>`;
        },
        diaryDetails(node, _, state, info) {
          const content = state.containerFlow(node, info);
          const open = (node as MarkdownNode).open ? " open" : "";
          return `<details${open}>\n\n${content}\n\n</details>`;
        },
      };
      this.data("toMarkdownExtensions", [...extensions, { handlers }]);
      return (tree, file) => {
        const root = tree as MarkdownNode;
        const definitions = referenceDefinitions(root);
        const definitionTree: MarkdownNode = {
          type: "root",
          children: definitions,
        };
        const referenceSource = definitions.length
          ? this.stringify(definitionTree) + "\n\n"
          : "";
        const parse: ParseFragment = (value, referencePosition) => {
          const fragment = this.parse(referenceSource + value) as MarkdownNode;
          const children = (fragment.children ?? []).filter(
            (node) =>
              (node.position?.start.offset ?? 0) >= referenceSource.length,
          );
          children.forEach((node) =>
            setFragmentPositions(node, referencePosition),
          );
          return children;
        };
        convertHtml(root, parse, String(file.value));
      };
    },
);

const inlineHtml = inlineTags.map((tag) =>
  $markSchema(`diary-${tag}`, () => ({
    inclusive: false,
    priority: 45,
    parseDOM: [{ tag }],
    toDOM: () => [tag, 0],
    parseMarkdown: {
      match: (node) => node.type === `diary-${tag}`,
      runner: (state, node, mark) => {
        if (state.hasMark(mark)) {
          state.next(node.children);
          return;
        }
        state.openMark(mark).next(node.children).closeMark(mark);
      },
    },
    toMarkdown: {
      match: (mark) => mark.type.name === `diary-${tag}`,
      runner: (state, mark) => {
        state.withMark(mark, "diaryInlineHtml", undefined, { tag });
      },
    },
  })),
);

const diarySummary = $nodeSchema("diarySummary", () => ({
  content: "inline*",
  defining: true,
  parseDOM: [{ tag: "summary" }],
  toDOM: () => ["summary", { tabindex: "0" }, 0],
  parseMarkdown: {
    match: (node) => node.type === "diarySummary",
    runner: (state, node, type) => {
      state.openNode(type).next(node.children).closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "diarySummary",
    runner: (state, node) => {
      state.openNode("diarySummary").next(node.content).closeNode();
    },
  },
}));

const diaryDetails = $nodeSchema("diaryDetails", () => ({
  group: "block",
  content: "diarySummary? block*",
  defining: true,
  attrs: { open: { default: false, validate: "boolean" } },
  parseDOM: [
    {
      tag: "details",
      getAttrs: (element) => ({ open: element.hasAttribute("open") }),
    },
  ],
  toDOM: (node) => ["details", node.attrs.open ? { open: "" } : {}, 0],
  parseMarkdown: {
    match: (node) => node.type === "diaryDetails",
    runner: (state, node, type) => {
      state.openNode(type, { open: node.open }).next(node.children).closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "diaryDetails",
    runner: (state, node) => {
      state
        .openNode("diaryDetails", undefined, { open: node.attrs.open })
        .next(node.content)
        .closeNode();
    },
  },
}));

const diaryHtmlBlock = $nodeSchema("diaryHtmlBlock", () => ({
  atom: true,
  group: "block",
  attrs: { value: { default: "", validate: "string" } },
  toDOM: (node) => [
    "pre",
    { "data-diary-source": "", contenteditable: "false" },
    node.attrs.value,
  ],
  parseMarkdown: {
    match: (node) => node.type === "diaryHtmlBlock",
    runner: (state, node, type) => {
      state.addNode(type, { value: node.value });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "diaryHtmlBlock",
    runner: (state, node) => {
      state.addNode("html", undefined, node.attrs.value);
    },
  },
}));

const diaryDetailsView = $view(diaryDetails.node, () => (node) => {
  const details = document.createElement("details");
  details.open = node.attrs.open;
  const ownerDocument = details.ownerDocument;

  // Chrome can send both mouse events to the enclosing details and skip click.
  const hitsRetargetedSummary = (event: MouseEvent) => {
    const summary = details.firstElementChild;
    return (
      event.target === details &&
      event.button === 0 &&
      summary?.tagName === "SUMMARY" &&
      summary.contains(
        ownerDocument.elementFromPoint(event.clientX, event.clientY),
      )
    );
  };
  const finishRetargetedClick = (event: MouseEvent) => {
    if (hitsRetargetedSummary(event)) details.open = !details.open;
  };
  details.addEventListener("mousedown", (event) => {
    if (!hitsRetargetedSummary(event)) return;
    event.preventDefault();
    ownerDocument.addEventListener("mouseup", finishRetargetedClick, {
      once: true,
    });
  });
  details.addEventListener("click", (event) => {
    const summary = details.firstElementChild;
    if (
      summary?.tagName === "SUMMARY" &&
      event.target instanceof Node &&
      summary.contains(event.target)
    ) {
      event.preventDefault();
      details.open = !details.open;
    }
  });
  details.addEventListener("keydown", (event) => {
    const summary = details.firstElementChild;
    if (
      summary?.tagName !== "SUMMARY" ||
      event.target !== summary ||
      event.isComposing ||
      (event.key !== "Enter" && event.key !== " ")
    ) {
      return;
    }

    // A focused summary is a disclosure control, even inside the editor.
    event.preventDefault();
    if (!event.repeat) details.open = !details.open;
  });
  return {
    dom: details,
    contentDOM: details,
    destroy: () =>
      ownerDocument.removeEventListener("mouseup", finishRetargetedClick),
    // Opening a fold is a reading action and does not edit the Markdown.
    ignoreMutation: (mutation) =>
      mutation.type === "attributes" &&
      mutation.target === details &&
      mutation.attributeName === "open",
  };
});

export async function configureDiaryMarkdown(editor: Editor) {
  // Expose folded Markdown before resolving references or converting raw HTML.
  await editor.remove([...remarkHtmlTransformer, ...remarkInlineLinkPlugin]);
  editor.use([
    ...inlineHtml.flat(),
    ...diarySummary,
    ...diaryDetails,
    diaryDetailsView,
    ...diaryHtmlBlock,
    ...diaryAlert,
    ...diaryAlertRemark,
    ...diaryHtmlRemark,
    ...remarkInlineLinkPlugin,
    ...remarkUnsupportedPlugin,
  ]);
}
