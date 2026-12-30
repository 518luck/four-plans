import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { chatMoreTabName, moreGroups } from "../src/chatMoreTabs.ts";
import WorkspaceBreadcrumb from "../src/WorkspaceBreadcrumb.tsx";

test("更多页的面包屑在「更多」后追加当前标签", () => {
  for (const { id } of moreGroups.flatMap(({ tabs }) => tabs)) {
    const html = renderToStaticMarkup(
      createElement(WorkspaceBreadcrumb, {
        page: chatMoreTabName(id),
        parent: "更多",
        onOpenOverview: () => {},
      }),
    );
    const document = new DOMParser().parseFromString(html, "text/html");
    const items = Array.from(
      document.querySelectorAll(".breadcrumb > li"),
      (el) => el.textContent.trim(),
    ).filter(Boolean);
    assert.deepEqual(items, ["四格计划", "更多", chatMoreTabName(id)]);
    assert.equal(
      document.querySelector(".breadcrumb-parent").textContent,
      "更多",
    );
    assert.equal(
      document.querySelector('[data-slot="breadcrumb-page"]').textContent,
      chatMoreTabName(id),
    );
  }
});
