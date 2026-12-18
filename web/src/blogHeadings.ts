import { markdownLanguage } from "@codemirror/lang-markdown";
import { taskMarkdownText } from "./taskMarkdown.ts";

export function blogHeadings(markdown: string) {
  // CodeMirror 的文档位置按单字符换行计算。
  const text = markdown.replaceAll("\r\n", "\n");
  const headings: {
    level: number;
    label: string;
    from: number;
    index: number;
  }[] = [];
  let index = 0;
  const root = markdownLanguage.parser.parse(text).topNode;
  for (let node = root.firstChild; node; node = node.nextSibling) {
    const match = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name);
    if (!match) continue;
    const label = taskMarkdownText(text.slice(node.from, node.to));
    if (label)
      headings.push({ level: Number(match[1]), label, from: node.from, index });
    index++;
  }
  return headings;
}

type Heading = ReturnType<typeof blogHeadings>[number];

// 以同级同名标题中的顺序辨认选中章节。同名标题数量改变时取消高亮。
export function headingSelection(headings: Heading[], heading: Heading) {
  const { level, label } = heading;
  const matches = headings.filter(
    (h) => h.level === level && h.label === label,
  );
  return {
    level,
    label,
    ordinal: matches.indexOf(heading),
    count: matches.length,
  };
}

export function selectedHeading(
  headings: Heading[],
  selection: ReturnType<typeof headingSelection> | null,
) {
  if (!selection) return;
  const matches = headings.filter(
    (h) => h.level === selection.level && h.label === selection.label,
  );
  if (matches.length === selection.count) return matches[selection.ordinal];
}

// 跨级标题挂在最近的较浅标题下，折叠时保留原文的跳转位置。
export function outlineRows(headings: Heading[]) {
  const parents: { level: number; key: string }[] = [];
  const counts = new Map<string, number>();
  return headings.map((heading, i) => {
    while (parents.length && parents.at(-1)!.level >= heading.level)
      parents.pop();
    const name = heading.level + ":" + heading.label;
    const ordinal = counts.get(name) ?? 0;
    counts.set(name, ordinal + 1);
    const key = ordinal + ":" + name;
    const ancestors = parents.map((p) => p.key);
    const branch = headings[i + 1]?.level > heading.level;
    if (branch) parents.push({ level: heading.level, key });
    return { heading, key, ancestors, branch };
  });
}
