import { parser, RuleType, type MarkdownToJSX } from "markdown-to-jsx/react";

function readText(nodes: MarkdownToJSX.ASTNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case RuleType.text:
        case RuleType.codeInline:
          return node.text;
        case RuleType.codeBlock:
          return node.text + "\n";
        case RuleType.textFormatted:
        case RuleType.link:
          return readText(node.children);
        case RuleType.heading:
        case RuleType.paragraph:
        case RuleType.blockQuote:
          return readText(node.children) + "\n";
        case RuleType.orderedList:
        case RuleType.unorderedList:
          return (
            node.items.map((item) => readText(item).trim()).join("\n") + "\n"
          );
        case RuleType.table:
          return (
            [node.header, ...node.cells]
              .map((row) => row.map(readText).join(" · "))
              .join("\n") + "\n"
          );
        case RuleType.image:
          return node.alt ?? "";
        case RuleType.gfmTask:
          return node.completed ? "☑ " : "☐ ";
        case RuleType.htmlBlock:
          return readText(node.children ?? []);
        case RuleType.breakLine:
        case RuleType.breakThematic:
          return "\n";
        default:
          return "";
      }
    })
    .join("");
}

export function taskMarkdownText(markdown: string) {
  return readText(parser(markdown, { disableFrontmatter: true })).trim();
}

export function joinTaskMarkdown(title: string, notes: string) {
  // Titles stored by the API are plain text, even when they contain Markdown punctuation.
  const firstLine = title
    .trim()
    .replace(/\s*[\r\n]+\s*/g, " ")
    // Autolinks in the visual editor treat backslashes as part of the URL.
    .replace(/(?:https?:\/\/|www\.)\S+|[\\`*_~[\]#<>&!=+-]/gi, (part) =>
      part.length === 1 ? "\\" + part : part,
    )
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2");
  const separator = notes.includes("\r\n") ? "\r\n\r\n" : "\n\n";
  return notes ? firstLine + separator + notes : firstLine;
}

export function splitTaskMarkdown(markdown: string) {
  const content = markdown.trimStart();
  const lineBreak = content.search(/[\r\n]/);
  const firstLine = lineBreak === -1 ? content : content.slice(0, lineBreak);
  return {
    title: taskMarkdownText(firstLine),
    notes: lineBreak === -1 ? "" : content.slice(lineBreak).trim(),
  };
}
