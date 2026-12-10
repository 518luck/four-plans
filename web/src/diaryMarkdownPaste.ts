import type { MarkdownNode } from "@milkdown/kit/transformer";

const referenceDefinition = /^\[(?!\^)[^\]\r\n]+\]:[ \t]+\S/m;

export function readDiaryMarkdownPaste(
  clipboard: Pick<DataTransfer, "getData">,
) {
  const markdown = clipboard.getData("text/markdown");
  if (markdown.trim()) return markdown;

  const plain = clipboard.getData("text/plain");
  if (!plain.trim() || !/[\r\n]/.test(plain)) return;

  const vscode = clipboard.getData("vscode-editor-data");
  if (vscode) {
    try {
      const mode: unknown = JSON.parse(vscode)?.mode;
      if (mode === "markdown" || mode === "plaintext") return plain;
      if (typeof mode === "string" && mode) return;
    } catch {
      // Malformed clipboard metadata has no effect on the paste.
    }
  }

  const html = clipboard.getData("text/html");
  if (!html) return plain;

  // A copied Markdown code block can include both its text and an HTML
  // representation. Keep the text, including its original blank lines.
  if (!/<pre[\s>]/i.test(html)) return;
  const fragment = document.createElement("template");
  fragment.innerHTML = html;
  const pre = fragment.content.firstElementChild;
  if (fragment.content.childElementCount !== 1 || pre?.tagName !== "PRE")
    return;
  const code = pre.querySelector("code");
  const normalized = (value: string) => value.replace(/\r\n?/g, "\n").trimEnd();
  if (
    normalized(code?.textContent ?? pre.textContent ?? "") !== normalized(plain)
  )
    return;

  const markedMarkdown = code?.matches(".language-markdown, .language-md");
  const markdownDocument =
    /^#{1,6}[ \t]+\S/m.test(plain) && referenceDefinition.test(plain);
  if (markedMarkdown || markdownDocument) return plain;
}

export function hasJoinedDiaryReference(
  markdown: string,
  parse: (text: string) => MarkdownNode,
) {
  if (!referenceDefinition.test(markdown)) return false;

  function visit(node: MarkdownNode, inList = false): boolean {
    if (inList && node.type === "paragraph") {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) {
        // Column-one definitions inside the paragraph have been consumed
        // as lazy continuation lines of the list item.
        const lines = markdown.slice(start, end).split("\n").slice(1);
        return lines.some((line) => referenceDefinition.test(line));
      }
    }
    return (
      node.children?.some((child) =>
        visit(child, inList || node.type === "listItem"),
      ) ?? false
    );
  }

  return visit(parse(markdown));
}
