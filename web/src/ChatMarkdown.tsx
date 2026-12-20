import { createElement, Fragment, memo, type ReactNode } from "react";
import { compiler, type MarkdownToJSX, RuleType } from "markdown-to-jsx/react";
import remend from "remend";
import { fadeDuration, type ReplyFrame } from "./chatStream";
import "./chat-markdown.css";

const options: MarkdownToJSX.Options = {
  forceBlock: true,
  wrapper: null,
  disableParsingRawHTML: true,
  disableFrontmatter: true,
  overrides: {
    h1: "h3",
    h2: "h3",
    h3: "h4",
    h5: "h4",
    h6: "h4",
    pre: { props: { tabIndex: 0 } },
  },
};

const fade = { animationDuration: fadeDuration + "ms" };

export function revealText(
  text: string,
  additions?: ReplyFrame["additions"],
  start = 0,
  end = text.length,
): ReactNode {
  if (!additions?.length || end <= additions[0].start)
    return text.slice(start, end);
  const parts: ReactNode[] = [text.slice(start, additions[0].start)];
  for (const [index, part] of additions.entries()) {
    const from = Math.max(start, part.start);
    const to = Math.min(end, additions[index + 1]?.start ?? end);
    if (from < to)
      parts.push(
        <span className="ai-chat-addition" key={from} style={fade}>
          {text.slice(from, to)}
        </span>,
      );
  }
  return parts;
}

// Keep emphasis (including Chinese text next to **), inline code and their widths
// stable until the delimiter arrives. The Markdown parser handles links and tables.
function preview(text: string) {
  return remend(text.replace(/\n(?:`{1,2}|~{1,2}|-{1,2})$/, ""), {
    links: false,
    images: false,
    katex: false,
    comparisonOperators: false,
    singleTilde: false,
    htmlTags: false,
  });
}

const ChatMarkdown = memo(function ChatMarkdown({
  text,
  streaming = false,
  additions,
}: {
  text: string;
  streaming?: boolean;
  additions?: ReplyFrame["additions"];
}) {
  let cursor = 0;
  // Match rendered leaves in source order. Never split Markdown syntax or wrap old paragraphs.
  function reveal(value: string): ReactNode {
    if (!additions?.length || !value) return value;
    const start = text.indexOf(value, cursor);
    if (start < 0) return value;
    cursor = start + value.length;
    return revealText(text, additions, start, cursor);
  }

  const content = compiler(streaming ? preview(text) : text, {
    ...options,
    optimizeForStreaming: streaming,
    // Inline and fenced code bypass the text rule. Keep the parser's element
    // and props so that a scrolled code block survives the end of the stream.
    createElement(tag, props, ...children) {
      if (tag === "code" && typeof children[0] === "string") {
        children[0] = reveal(children[0]);
      }
      return createElement(tag, props, ...children);
    },
    renderRule(next, node, _renderChildren, state) {
      if (node.type === RuleType.text && (streaming || additions?.length)) {
        const value =
          streaming && text.endsWith(node.text)
            ? node.text.replace(/[*~]+$/, "")
            : node.text;
        const part = reveal(value);
        return typeof part === "string" ? (
          part
        ) : (
          <Fragment key={state.key}>{part}</Fragment>
        );
      }
      if (node.type !== RuleType.codeBlock) return next();
      return (
        <div className="ai-chat-code" key={state.key}>
          {node.lang && <div>{node.lang}</div>}
          {next()}
        </div>
      );
    },
  });
  return <div className="ai-chat-markdown">{content}</div>;
});

export default ChatMarkdown;
