import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DiaryPage from "../src/DiaryPage.tsx";

vi.mock("../src/LazyMarkdownEditor.tsx", () => ({
  preloadMarkdownEditor() {},
  default: ({ markdown, onChange }) =>
    createElement("textarea", {
      "aria-label": "日记正文",
      defaultValue: markdown,
      onChange: (event) => onChange(event.target.value),
    }),
}));

for (const id of [undefined, 42]) {
  test(`${id ? "编辑" : "新建"}日记切走再返回，继续编辑并保存完整草稿`, async () => {
    const date = "2026-10-13";
    const note = { id, date, content: "原文", version: "a".repeat(32) };
    const onClose = vi.fn();
    const onUnauthorized = vi.fn();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_, init) =>
        init.method === "POST" || init.method === "PUT"
          ? Response.json({ ...note, ...JSON.parse(init.body), id: id ?? 43 })
          : Response.json({ note }),
      );
    const page = (active) =>
      createElement(DiaryPage, {
        kind: "entry",
        id,
        date,
        active,
        onClose,
        onUnauthorized,
      });
    const view = render(page(true));
    const body = await screen.findByLabelText("日记正文");
    assert.equal(body.value, id ? note.content : "");
    fireEvent.change(body, { target: { value: "待保存的修改" } });
    view.rerender(page(false));
    await waitFor(() => assert.ok(!screen.queryByLabelText("日记正文")));
    view.rerender(page(true));
    const restored = await screen.findByLabelText("日记正文");
    assert.equal(restored.value, "待保存的修改");
    fireEvent.change(restored, {
      target: { value: restored.value + "，继续写" },
    });
    fireEvent.click(screen.getByRole("button", { name: "关闭日记" }));
    await waitFor(() => assert.equal(onClose.mock.calls.length, 1));
    assert.equal(fetch.mock.lastCall[1].method, id ? "PUT" : "POST");
    assert.equal(onClose.mock.calls[0][0].content, "待保存的修改，继续写");
  });
}
