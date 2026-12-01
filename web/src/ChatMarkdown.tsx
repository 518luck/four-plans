import { Fragment, type ReactNode } from "react";
import "./chat-markdown.css";

function inline(text: string): ReactNode[] {
  const tokens = /(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|__[^_\n]+__)/g;
  return text.split(tokens).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.charCodeAt(0) === 96)
      return <code key={index}>{part.slice(1, -1)}</code>;
    return <strong key={index}>{part.slice(2, -2)}</strong>;
  });
}

const fence = /^\s*\x60{3,}\s*([\w+#.-]*)\s*$/;
const listItem = /^\s*(?:([-+*])|(\d+)[.)])\s+(.+)$/;
const heading = /^(#{1,6})\s+(.+)$/;

export default function ChatMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const key = index;
    const line = lines[index++];
    if (!line.trim()) continue;
    const code = line.match(fence);
    if (code) {
      const codeLines: string[] = [];
      while (index < lines.length && !fence.test(lines[index]))
        codeLines.push(lines[index++]);
      if (index < lines.length) index++;
      blocks.push(
        <div className="ai-chat-code" key={key}>
          {code[1] && <div>{code[1]}</div>}
          <pre tabIndex={0}>
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>,
      );
      continue;
    }
    const item = line.match(listItem);
    if (item) {
      const items = [item[3]];
      const ordered = Boolean(item[2]);
      while (index < lines.length) {
        const next = lines[index].match(listItem);
        if (!next || Boolean(next[2]) !== ordered) break;
        items.push(next[3]);
        index++;
      }
      const list = items.map((value, position) => (
        <li key={position}>{inline(value)}</li>
      ));
      blocks.push(
        ordered ? (
          <ol key={key} start={Number(item[2])}>
            {list}
          </ol>
        ) : (
          <ul key={key}>{list}</ul>
        ),
      );
      continue;
    }
    const title = line.match(heading);
    if (title) {
      const Heading = title[1].length < 3 ? "h3" : "h4";
      blocks.push(<Heading key={key}>{inline(title[2])}</Heading>);
      continue;
    }
    const paragraph = [line];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !fence.test(lines[index]) &&
      !listItem.test(lines[index]) &&
      !heading.test(lines[index])
    ) {
      paragraph.push(lines[index++]);
    }
    blocks.push(
      <p key={key}>
        {paragraph.map((value, position) => (
          <Fragment key={position}>
            {position > 0 && <br />}
            {inline(value)}
          </Fragment>
        ))}
      </p>,
    );
  }
  return <div className="ai-chat-markdown">{blocks}</div>;
}
