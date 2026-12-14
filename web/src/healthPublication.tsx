import { createElement, Fragment, type ReactNode } from "react";
import { request } from "./api";
import { readHandbook } from "./healthHandbook";
import { handbook } from "./healthLibrary";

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
function textNodes(parent: Element): ReactNode {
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

function readArticle(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  root
    .querySelectorAll(
      "script, style, svg, template, noscript, iframe, button, .sr-only",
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
  return (
    <>
      <h1>{title.textContent.trim()}</h1>
      {date && <small>{date.textContent.trim()}</small>}
      {Array.from(sections, (section, i) => {
        const question = section.querySelector(".sf-accordion__trigger-panel");
        const answer = section.querySelector(".sf-accordion__content");
        return (
          <section key={i}>
            {question && answer && <h2>{question.textContent.trim()}</h2>}
            {textNodes(answer ?? section)}
          </section>
        );
      })}
    </>
  );
}

export async function loadPublication(url: string, signal: AbortSignal) {
  // WHO 和 CDC 支持直接跨域读取。卫健委和 NIMH 仅通过站内固定入口读取。
  if (url.startsWith("https://")) {
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    });
    if (!response.ok) throw new Error("无法读取原文");
    return readArticle(await response.text());
  }
  return request(url, { signal, timeoutMs: 30000 }, async (response) => {
    if (url !== handbook) return readArticle(await response.text());
    const paragraphs = await readHandbook(await response.arrayBuffer(), signal);
    return (
      <>
        {paragraphs.map(({ text, heading, entry }, index) => {
          const Tag = index === 0 ? "h1" : heading ? "h2" : entry ? "h3" : "p";
          return (
            <Tag key={index} data-entry={entry}>
              {text}
            </Tag>
          );
        })}
      </>
    );
  });
}

const translations = import.meta.glob<string>("./health-zh/*.md", {
  query: "?raw",
  import: "default",
});

export async function loadTranslation(name: string) {
  const [markdown, { compiler }] = await Promise.all([
    translations[`./health-zh/${name}.md`](),
    import("markdown-to-jsx/react"),
  ]);
  return compiler(markdown, {
    wrapper: null,
    disableParsingRawHTML: true,
    disableAutoLink: true,
  });
}
