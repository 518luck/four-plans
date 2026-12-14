export interface Article {
  title: string;
  date?: string;
  sections: { question?: string; body: string }[];
}

export function readArticle(root: ParentNode): Article {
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
