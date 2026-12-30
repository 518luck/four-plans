import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fireEvent, render } from "@testing-library/react";
import { test } from "vitest";
import { chatMoreTabName, moreGroups } from "../src/chatMoreTabs.ts";
import { perceptionScopeCrumb } from "../../shared/perception.ts";
import WorkspaceBreadcrumb from "../src/WorkspaceBreadcrumb.tsx";

function parseCrumbs(html) {
  const document = new DOMParser().parseFromString(html, "text/html");
  return {
    document,
    items: Array.from(document.querySelectorAll(".breadcrumb > li"), (el) =>
      el.textContent.trim(),
    ).filter(Boolean),
  };
}

test("更多页的面包屑在「更多」后追加当前标签", () => {
  for (const { id } of moreGroups.flatMap(({ tabs }) => tabs)) {
    const html = renderToStaticMarkup(
      createElement(WorkspaceBreadcrumb, {
        page: chatMoreTabName(id),
        trail: [{ label: "更多" }],
        onOpenOverview: () => {},
      }),
    );
    const { document, items } = parseCrumbs(html);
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

test("感知范围配置详情的面包屑追加页面名称", () => {
  for (const [scope, crumb] of [
    ["global", "全局感知"],
    ["board", "计划总览"],
    ["life-map-calendar", "节日日历"],
    ["mcp", "MCP"],
  ]) {
    const html = renderToStaticMarkup(
      createElement(WorkspaceBreadcrumb, {
        page: perceptionScopeCrumb(scope),
        trail: [{ label: "更多" }, { label: "感知范围", onClick: () => {} }],
        onOpenOverview: () => {},
      }),
    );
    const { document, items } = parseCrumbs(html);
    assert.deepEqual(items, ["四格计划", "更多", "感知范围", crumb]);
    assert.equal(
      document.querySelector('[data-slot="breadcrumb-page"]').textContent,
      crumb,
    );
    assert.equal(
      document.querySelector(".breadcrumb-parent").textContent,
      "更多",
    );
  }
});

test("面包屑的感知范围可点击返回", () => {
  let closed = 0;
  const view = render(
    createElement(WorkspaceBreadcrumb, {
      page: "计划总览",
      trail: [
        { label: "更多" },
        { label: "感知范围", onClick: () => closed++ },
      ],
      onOpenOverview: () => {},
    }),
  );
  const link = view.getByRole("button", { name: "感知范围" });
  assert.ok(link.classList.contains("breadcrumb-link"));
  fireEvent.click(link);
  assert.equal(closed, 1);
  view.unmount();
});
