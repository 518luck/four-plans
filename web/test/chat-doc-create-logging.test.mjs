import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { logger } from "../../shared/logger.ts";
import { toast } from "../src/components/ui/toast";

vi.mock("../src/chatDocs/store", () => ({
  createDoc: async () => {
    throw new Error("chunk load failed");
  },
}));

import { CreateDocument } from "../src/chatDocs/plugin.tsx";
import { createDock } from "../src/chatDock/dock.ts";

test("新建文档的本地或动态导入失败记录 chat.doc_create_failed", async (t) => {
  const logs = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => logs.push(entry));
  const add = vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  const sessionId = "a".repeat(24);
  render(
    createElement(CreateDocument, {
      sessionId,
      dock: createDock(sessionId),
      library: "library",
      disabled: false,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "文档" }));
  await waitFor(() =>
    expect(logs.map((entry) => entry.event)).toContain(
      "chat.doc_create_failed",
    ),
  );
  expect(logs[0].message).toBe("chunk load failed");
  expect(add).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "error",
      title: "创建文档失败，请重试",
    }),
  );
});
