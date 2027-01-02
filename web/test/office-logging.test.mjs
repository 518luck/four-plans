import { createElement } from "react";
import { render, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";

const docx = vi.hoisted(() => ({
  reject: true,
  importError: undefined,
}));

vi.mock("@extend-ai/react-docx", () => ({
  DocxEditorViewer: () => null,
  setWasmSource: () => {},
  useDocxEditor: () => ({
    importDocxFile: () =>
      docx.reject
        ? Promise.reject(new Error("bad private-name.docx"))
        : Promise.resolve(),
    importError: docx.importError,
    isImporting: false,
    viewOnlyReason: "read-only",
  }),
}));

vi.mock("@extend-ai/react-xlsx", () => ({
  XlsxViewer: () => null,
  setWasmSource: () => {},
  useXlsxViewerController: () => ({
    error: new Error("bad private-name.xlsx"),
    activeCellAddress: undefined,
    activeSheet: undefined,
    selectedCellFormula: undefined,
    selectedValue: undefined,
  }),
}));

vi.mock("@extend-ai/react-pptx", async () => {
  const { useEffect } = await import("react");
  return {
    setWasmSource: () => {},
    ReactPptxViewer: ({ onError }) => {
      useEffect(() => {
        onError?.(new Error("bad private-name.pptx"));
      }, [onError]);
      return null;
    },
  };
});

import Word from "../src/chatFiles/Word.tsx";
import Excel from "../src/chatFiles/Excel.tsx";
import Slides from "../src/chatFiles/Slides.tsx";

function warnings(t) {
  const result = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => result.push(entry));
  t.onTestFinished(() =>
    expect(JSON.stringify(result)).not.toMatch(/private-name/),
  );
  return result;
}

function props(name) {
  return {
    data: new ArrayBuffer(4),
    name,
    editing: false,
    edit() {},
    cancel() {},
    save() {},
  };
}

test("Word 导入拒绝记录 chat.word_open_failed 并显示失败提示", async (t) => {
  const logs = warnings(t);
  render(createElement(Word, props("private-name.docx")));
  await waitFor(() =>
    expect(logs.map((entry) => entry.event)).toContain("chat.word_open_failed"),
  );
  expect(logs[0].message).toBe("bad [REDACTED]");
  expect(logs[0].format).toBe("docx");
});

test("Word 导入错误状态只记录一次", async (t) => {
  const logs = warnings(t);
  docx.reject = false;
  docx.importError = new Error("bad private-name.docx");
  t.onTestFinished(() => {
    docx.reject = true;
    docx.importError = undefined;
  });
  const view = render(createElement(Word, props("private-name.docx")));
  view.rerender(createElement(Word, props("private-name.docx")));
  await waitFor(() =>
    expect(
      logs.filter((entry) => entry.event === "chat.word_open_failed"),
    ).toHaveLength(1),
  );
});

test("Excel 打开失败记录 chat.xlsx_open_failed", async (t) => {
  const logs = warnings(t);
  render(createElement(Excel, props("private-name.xlsx")));
  await waitFor(() =>
    expect(logs.map((entry) => entry.event)).toContain("chat.xlsx_open_failed"),
  );
  expect(logs[0].message).toBe("bad [REDACTED]");
  expect(logs[0].format).toBe("xlsx");
});

test("Slides 渲染失败记录 chat.pptx_open_failed", async (t) => {
  const logs = warnings(t);
  render(createElement(Slides, props("private-name.pptx")));
  await waitFor(() =>
    expect(logs.map((entry) => entry.event)).toContain("chat.pptx_open_failed"),
  );
  expect(logs[0].message).toBe("bad [REDACTED]");
  expect(logs[0].format).toBe("pptx");
});
