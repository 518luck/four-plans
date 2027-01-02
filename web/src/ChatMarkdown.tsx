import { createElement, Fragment, memo, type ReactNode } from "react";
import { compiler, type MarkdownToJSX, RuleType } from "markdown-to-jsx/react";
import remend from "remend";
// Unmodified Streamdown 2.8.4 splitter. See /streamdown-LICENSE.txt.
import { parseMarkdownIntoBlocks } from "../vendor/streamdown/parse-blocks";
import ChatCodeTokens from "./ChatCodeTokens";
import { fadeDuration, type ReplyFrame } from "./chatStream";
import ReplyFiles from "./chatFiles/ReplyFiles";
import { splitReplyDelivery } from "./chatFiles/artifacts";
import "./chat-markdown.css";

const options: MarkdownToJSX.Options = {
  forceBlock: true,
  wrapper: null,
  disableParsingRawHTML: true,
  disableFrontmatter: true,
  overrides: {
    pre: { props: { tabIndex: 0 } },
  },
};

const proseOverrides: MarkdownToJSX.Options["overrides"] = {
  ...options.overrides,
  h1: { component: "h2" },
  h2: { component: "h3" },
  h3: { component: "h4" },
  h4: { component: "h5" },
  h5: { component: "h6" },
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
  return remend(text.replace(/(?:^|\n)(?:`{1,2}|~{1,2}|-{1,2})$/, ""), {
    links: false,
    images: false,
    katex: false,
    comparisonOperators: false,
    singleTilde: false,
    htmlTags: false,
  });
}

type MarkdownProps = {
  text: string;
  streaming?: boolean;
  additions?: ReplyFrame["additions"];
  prose?: boolean;
};

const MarkdownBlock = memo(function MarkdownBlock({
  text,
  streaming,
  additions,
  prose,
}: MarkdownProps) {
  let cursor = 0;
  // Match rendered leaves in source order. Never split Markdown syntax or wrap old paragraphs.
  function reveal(value: string): ReactNode {
    if (!additions?.length || !value) return value;
    const start = text.indexOf(value, cursor);
    if (start < 0) return value;
    cursor = start + value.length;
    return revealText(text, additions, start, cursor);
  }

  return compiler(streaming ? preview(text) : text, {
    ...options,
    overrides: prose ? proseOverrides : options.overrides,
    optimizeForStreaming: streaming,
    // The parser emits inline code and non-chat fences outside its text rule.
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
      if (prose && node.type === RuleType.table)
        return (
          <div className="ai-chat-table" tabIndex={0} key={state.key}>
            {next()}
          </div>
        );
      if (node.type !== RuleType.codeBlock) return next();
      return (
        <div className="ai-chat-code" key={state.key}>
          {node.lang && <div>{node.lang}</div>}
          {prose ? (
            <pre tabIndex={0}>
              <code className={node.lang ? "language-" + node.lang : undefined}>
                {node.lang && !streaming && !additions?.length ? (
                  <ChatCodeTokens language={node.lang} code={node.text} />
                ) : (
                  reveal(node.text)
                )}
              </code>
            </pre>
          ) : (
            next()
          )}
        </div>
      );
    },
  });
});

const ChatMarkdown = memo(function ChatMarkdown(props: MarkdownProps) {
  const { text, streaming, additions, prose } = props;
  const delivery = splitReplyDelivery(text);
  const body = delivery.body;
  const files = delivery.files.length ? (
    <ReplyFiles files={delivery.files} zip={delivery.zip} />
  ) : null;
  if (!prose)
    return (
      <div className="ai-chat-markdown">
        {body && <MarkdownBlock {...props} text={body} />}
        {files}
      </div>
    );

  // Streamdown reuses settled blocks on append and keeps reference definitions
  // with their document. Keep the same block keys when the saved reply arrives.
  // Block offsets are in LF units. Tool positions and the clipboard use the original text.
  const source = body.includes("\r") ? body.replace(/\r\n?/g, "\n") : body;
  const fades =
    source === body
      ? additions
      : additions?.map((part) => ({
          ...part,
          start:
            source.length -
            body.slice(part.start).replaceAll("\r\n", "\n").length,
        }));
  // In-page links need a single compiler pass to number duplicate heading IDs.
  const blocks = source.includes("](#")
    ? [source]
    : parseMarkdownIntoBlocks(source);
  let offset = 0;
  return (
    <div className="ai-chat-markdown ai-chat-prose">
      {blocks.map((block, index) => {
        const start = offset;
        offset += block.length;
        return (
          <MarkdownBlock
            key={index}
            prose
            text={block}
            streaming={!!streaming && index === blocks.length - 1}
            additions={blockAdditions(fades, start, offset)}
          />
        );
      })}
      {files}
    </div>
  );
});

// A completed block must stop receiving new animation props to stay memoized.
export function blockAdditions(
  additions: MarkdownProps["additions"],
  start: number,
  end: number,
) {
  if (!additions?.length || end <= additions[0].start) return;
  if (!start) return additions;
  return additions.map((part) => ({
    ...part,
    start: Math.max(0, part.start - start),
  }));
}

export default ChatMarkdown;
