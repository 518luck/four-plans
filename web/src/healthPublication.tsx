import { createElement, Fragment, type ReactNode } from "react";
import { request } from "./api";
import { readHandbook } from "./healthHandbook";
import { chineseOriginals, handbook } from "./healthLibrary";
import { localBook, type Article } from "./healthBooks";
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

function readArticle(html: string): Article {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  root
    .querySelectorAll(
      "script, style, svg, template, noscript, iframe, button, .sr-only, img, picture, video, audio",
    )
    .forEach((node) => node.remove());
  const title = root.querySelector(
    ".sf-item-header-wrapper h1, .qa-details__title, .cdc-page-title h1, main h1.splashBanner__title",
  );
  const date = root.querySelector(
    ".sf-item-header-wrapper .timestamp, .qa-details__title + span, .cdc-page-title-bar time",
  );
  const sections = root.querySelectorAll(
    "article.sf-detail-body-wrapper, .sf-accordion__panel, .cdc-dfe-body__top, .cdc-dfe-body__center, #content-sources, main .node__content",
  );
  if (
    !title ||
    !Array.from(sections).some((section) => section.textContent.trim())
  )
    throw new Error("无法识别原文");
  return {
    title: title.textContent.trim(),
    date: date?.textContent.trim(),
    sections: Array.from(sections, (section) => {
      const question = section.querySelector(".sf-accordion__trigger-panel");
      const answer = section.querySelector(".sf-accordion__content");
      return {
        question: answer ? question?.textContent.trim() : undefined,
        body: (answer ?? section).innerHTML,
      };
    }),
  };
}

async function downloadArticle(url: string, signal?: AbortSignal) {
  if (!url.startsWith("https://"))
    return request(url, { signal, timeoutMs: 30000 }, async (response) =>
      readArticle(await response.text()),
    );
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
      : AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error("无法读取原文");
  return readArticle(await response.text());
}

export function prepareOriginal(url: string) {
  return localBook(url, () => {
    if (url !== handbook) return downloadArticle(url);
    const signal = AbortSignal.timeout(30000);
    return request(url, { signal, timeoutMs: 30000 }, async (response) =>
      readHandbook(await response.arrayBuffer(), signal),
    );
  });
}

export async function loadPublication(url: string, signal: AbortSignal) {
  const book = chineseOriginals.has(url)
    ? await prepareOriginal(url)
    : await downloadArticle(url, signal);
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
