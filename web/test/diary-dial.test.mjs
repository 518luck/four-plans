import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { parseHTML } from "linkedom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("the diary dial follows current daylight in Beijing independently of the date filter", async (t) => {
  const vite = await createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { default: DiaryDateDial } = await vite.ssrLoadModule(
    "/src/DiaryDateDial.tsx",
  );
  let now;
  t.mock.method(Date, "now", () => now);
  function render(today, filter) {
    now = Date.parse(today + "T19:00:00+08:00");
    const { document } = parseHTML(
      renderToStaticMarkup(
        createElement(DiaryDateDial, {
          sidebar: null,
          filter,
          today,
          active: false,
        }),
      ),
    );
    return {
      sky: document.querySelector("[data-sky]").getAttribute("data-sky"),
      selected: Array.from(
        document.querySelectorAll('button[aria-pressed="true"]'),
        (button) => button.getAttribute("aria-label"),
      ),
    };
  }

  const selected = ["2024年2月29日，0 篇", "2024年2月，0 篇"];
  assert.deepEqual(render("2026-06-14", "2024-02-29"), {
    sky: "day",
    selected,
  });
  assert.deepEqual(render("2026-12-14", "2024-02-29"), {
    sky: "night",
    selected,
  });
  assert.deepEqual(render("2026-12-14", "2025-06"), {
    sky: "night",
    selected: ["2025年6月，0 篇"],
  });
  assert.deepEqual(render("2026-06-14", null), { sky: "day", selected: [] });
});
