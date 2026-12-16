import type { HealthArticle, HealthArticleContent } from "../../shared/health";
import { createElement, Fragment, type ReactNode } from "react";
import { request } from "./api";
import type { Paragraph } from "../scripts/healthHandbook";
import { chineseOriginals } from "./healthLibrary";
import { readArticle, type Article } from "./healthBooks";
import { compiler } from "markdown-to-jsx/react";

const textTags = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "div",
  "p",
  "ul",
  "ol",
  "li",
  "br",
  "blockquote",
  "strong",
  "em",
  "b",
  "i",
  "sub",
  "sup",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "caption",
  "figcaption",
  "dl",
  "dt",
  "dd",
]);

// 仅用原文的文字和排版层级重建文档，不挂载远端节点、链接或属性。
function textNodes(parent: Element | DocumentFragment): ReactNode {
  return Array.from(parent.childNodes, (node, key) => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (!(node instanceof Element)) return null;
    const tag = node.localName;
    if (tag === "br") return <br key={key} />;
    if (node.matches('[role="table"]')) {
      return (
        <table key={key}>
          <tbody>
            {Array.from(node.querySelectorAll('[role="row"]'), (row, i) => {
              const Cell = row.matches(".cdc-header") ? "th" : "td";
              return (
                <tr key={i}>
                  {Array.from(
                    row.querySelectorAll('[role="cell"]'),
                    (cell, j) => (
                      <Cell key={j}>{textNodes(cell)}</Cell>
                    ),
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      );
    }
    return createElement(
      textTags.has(tag) ? tag : Fragment,
      { key },
      textNodes(node),
    );
  });
}

function parseEnglish(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  return readArticle(template.content);
}

async function downloadEnglish(url: string, signal: AbortSignal) {
  if (!url.startsWith("https://"))
    return request(url, { signal, timeoutMs: 30000 }, async (response) =>
      parseEnglish(await response.text()),
    );
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  });
  if (!response.ok) throw new Error("无法读取原文");
  return parseEnglish(await response.text());
}

type Library = Record<string, Article | Paragraph[]>;
let library: Promise<Library> | undefined;

// 登录后随健康页载入整个书库，同一次打开应用只取一次。
export function loadLibrary() {
  return (library ??= request<Library>("/api/health-reading/library").catch(
    (error) => {
      library = undefined;
      throw error;
    },
  ));
}

export async function loadPublication(url: string, signal: AbortSignal) {
  const book = chineseOriginals.has(url)
    ? (await loadLibrary())[url]
    : await downloadEnglish(url, signal);
  if (Array.isArray(book)) {
    return book.map(({ text, heading, entry }, index) => {
      const Tag = index === 0 ? "h1" : heading ? "h2" : entry ? "h3" : "p";
      return (
        <Tag key={index} data-entry={entry}>
          {text}
        </Tag>
      );
    });
  }
  const template = document.createElement("template");
  return (
    <>
      <h1>{book.title}</h1>
      {book.date && <small>{book.date}</small>}
      {book.sections.map(({ question, body }, i) => {
        template.innerHTML = body;
        return (
          <section key={i}>
            {question && <h2>{question}</h2>}
            {textNodes(template.content)}
          </section>
        );
      })}
      {chineseOriginals.has(url) && (
        <footer>
          <small>世界卫生组织（WHO） · {url}</small>
        </footer>
      )}
    </>
  );
}

const translations = import.meta.glob<string>("./health-zh/*.md", {
  eager: true,
  query: "?raw",
  import: "default",
});

export async function loadTranslation(name: string) {
  return compiler(translations[`./health-zh/${name}.md`], {
    wrapper: null,
    disableParsingRawHTML: true,
    disableAutoLink: true,
  });
}

export async function loadArchived(
  article: HealthArticle,
  signal: AbortSignal,
) {
  const { paragraphs, source, hasImages } = await request<HealthArticleContent>(
    "/api/health-reading/articles/" + article.id,
    { signal },
  );
  return (
    <>
      <h1>{article.title}</h1>
      <small>
        {article.date} · {source || "北京市卫健委"}
      </small>
      {hasImages && (
        <p>
          {paragraphs.length ? "书库保存了文字部分。" : "本篇为图片文章。"}
          <a
            className="health-disclosure"
            href={article.url}
            target="_blank"
            rel="noreferrer"
          >
            查看完整图文 ↗
          </a>
        </p>
      )}
      {paragraphs.map((text, i) => (
        <p key={i} className="health-article-text">
          {text}
        </p>
      ))}
    </>
  );
}
