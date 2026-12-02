import Markdown, { type MarkdownToJSX, RuleType } from "markdown-to-jsx/react";
import "./chat-markdown.css";

const options: MarkdownToJSX.Options = {
  forceBlock: true,
  forceWrapper: true,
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
  renderRule(next, node, _renderChildren, state) {
    if (node.type !== RuleType.codeBlock) return next();
    return (
      <div className="ai-chat-code" key={state.key}>
        {node.lang && <div>{node.lang}</div>}
        {next()}
      </div>
    );
  },
};

export default function ChatMarkdown({ text }: { text: string }) {
  return (
    <Markdown className="ai-chat-markdown" options={options}>
      {text}
    </Markdown>
  );
}
