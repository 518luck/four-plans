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
