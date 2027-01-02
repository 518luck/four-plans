import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { initSync } from "@open-agent-artifacts/markdown";
import { logger } from "../../shared/logger.ts";
import { noParameters } from "../../shared/chatToolParameters.ts";
import ChatToolDefinition from "../src/ChatToolDefinition.tsx";
import DiaryPage from "../src/DiaryPage.tsx";
import Document from "../src/chatDocs/Document.tsx";
import Share from "../src/chatDocs/Share.tsx";
import { createDock } from "../src/chatDock/dock.ts";
import { HostArtifactFrame } from "../src/chatHostArtifacts/HostArtifactFrame.tsx";
import { resetOpenArtifactsStatus } from "../src/chatHostArtifacts/status.ts";
import { loadArchived } from "../src/healthPublication.tsx";
import { toast } from "../src/components/ui/toast";
import { markdownDoc } from "./chat-doc-fixture.mjs";

vi.mock("../src/LazyMarkdownEditor.tsx", () => ({
  preloadMarkdownEditor() {},
  default: ({ markdown, onChange }) =>
    createElement("textarea", {
      "aria-label": "日记正文",
      defaultValue: markdown,
      onChange: (event) => onChange(event.target.value),
    }),
}));

initSync({
  module: readFileSync(
    createRequire(import.meta.url).resolve(
      "@open-agent-artifacts/markdown/dist/oad_markdown_bg.wasm",
    ),
  ),
});

const sessionId = "a".repeat(24);
const docId = "b".repeat(24);
const docUrl = `/api/chat/sessions/${sessionId}/docs/${docId}`;
const imagePath = `/api/chat/sessions/${sessionId}/docs/${docId}/images/${"c".repeat(16)}`;

function warnings(t) {
  const result = [];
  vi.spyOn(logger, "warn").mockImplementation((entry) => result.push(entry));
  t.onTestFinished(() =>
    expect(JSON.stringify(result)).not.toMatch(/private-body/),
  );
  return result;
}

test("作品状态读取失败仍降级为未配置，并只记录一次 artifacts.status_failed", async (t) => {
  const logs = warnings(t);
  resetOpenArtifactsStatus();
  t.onTestFinished(() => resetOpenArtifactsStatus());
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  render(
    createElement(HostArtifactFrame, {
      artifactId: "art_" + "1".repeat(24),
      type: "slides",
      sessionId,
      dock: createDock(sessionId),
    }),
  );
  await screen.findByText("Open Artifacts 服务未配置。");
  expect(logs.map((entry) => entry.event)).toEqual(["artifacts.status_failed"]);
  expect(logs[0]).toMatchObject({ status: 0, reason: "network" });
});

test("作品 iframe 握手校验失败限频记录，加载错误记录 frame_failed", async (t) => {
  const logs = warnings(t);
  resetOpenArtifactsStatus();
  t.onTestFinished(() => resetOpenArtifactsStatus());
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      configured: true,
      available: true,
      signedIn: true,
      user: "owner",
    }),
  );
  const artifactId = "art_" + "2".repeat(24);
  const view = render(
    createElement(HostArtifactFrame, {
      artifactId,
      type: "slides",
      sessionId,
      dock: createDock(sessionId),
    }),
  );
  const iframe = await waitFor(() => {
    const node = view.container.querySelector("iframe");
    expect(node).not.toBeNull();
    return node;
  });
  const source = {};
  Object.defineProperty(iframe, "contentWindow", {
    value: source,
    configurable: true,
  });
  const hello = {
    openArtifacts: "shell_hello",
    id: "art_" + "f".repeat(24),
    type: "slides",
    title: "标题",
  };
  await act(async () => {
    for (let i = 0; i < 2; i++)
      window.dispatchEvent(
        new MessageEvent("message", {
          data: hello,
          origin: window.location.origin,
          source,
        }),
      );
  });
  await act(async () => {
    iframe.dispatchEvent(new Event("error"));
  });
  await waitFor(() => {
    expect(logs.map((entry) => entry.event)).toContain(
      "artifacts.handshake_failed",
    );
    expect(logs.map((entry) => entry.event)).toContain(
      "artifacts.frame_failed",
    );
  });
  expect(
    logs.filter((entry) => entry.event === "artifacts.handshake_failed"),
  ).toHaveLength(1);
  expect(
    logs.find((entry) => entry.event === "artifacts.handshake_failed").reason,
  ).toBe("id_mismatch");
  expect(
    logs.find((entry) => entry.event === "artifacts.frame_failed"),
  ).toMatchObject({ reason: "load_error", route: "/a/:id" });
});

test("复制 Markdown 失败记录 clipboard.copy_failed 并遮盖正文", async (t) => {
  const logs = warnings(t);
  vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
    new Error("denied private-body"),
  );
  const ydoc = markdownDoc("private-body", "图文");
  t.onTestFinished(() => ydoc.destroy());
  render(createElement(Share, { ydoc, notify() {} }));
  fireEvent.click(screen.getByRole("button", { name: "分享" }));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "复制 Markdown" }),
  );
  await waitFor(() =>
    expect(logs.some((entry) => entry.event === "clipboard.copy_failed")).toBe(
      true,
    ),
  );
  const log = logs.find((entry) => entry.event === "clipboard.copy_failed");
  expect(log.message).toBe("denied [REDACTED]");
});

test("Word 导出失败记录 chat.doc_export_failed 且保留原有提示", async (t) => {
  const logs = warnings(t);
  const add = vi.spyOn(toast, "add").mockImplementation(() => "toast-id");
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "Content-Type": "image/png" },
      }),
  );
  const ydoc = markdownDoc(
    "private-body\n\n![春天](" + imagePath + ")",
    "图文",
  );
  t.onTestFinished(() => ydoc.destroy());
  const { MarkdownDocx } = await import("markdown-docx");
  vi.spyOn(MarkdownDocx.defaultOptions, "imageAdapter").mockResolvedValue(null);
  render(createElement(Share, { ydoc, notify() {} }));
  fireEvent.click(screen.getByRole("button", { name: "分享" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: /Word/ }));
  await waitFor(() =>
    expect(logs.some((entry) => entry.event === "chat.doc_export_failed")).toBe(
      true,
    ),
  );
  const log = logs.find((entry) => entry.event === "chat.doc_export_failed");
  expect(log.format).toBe("docx");
  expect(log.message).toContain("图片");
  expect(add).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "error",
      title: "导出未完成，请确认图片可以加载后重试",
    }),
  );
});

test("工具定义复制失败记录 clipboard.copy_failed", async (t) => {
  const logs = warnings(t);
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
    new Error("clipboard blocked"),
  );
  render(
    createElement(ChatToolDefinition, {
      tool: {
        name: "read_plans",
        label: "查看近期计划",
        description: "默认说明",
        parameters: noParameters,
      },
      save: async () => true,
      editing: false,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "复制函数定义" }));
  await waitFor(() =>
    expect(logs.map((entry) => entry.event)).toContain("clipboard.copy_failed"),
  );
});

test("文档数据解码失败记录 chat.doc_open_failed decode_failed", async (t) => {
  const logs = warnings(t);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      id: docId,
      revision: 1,
      title: "",
      data: "%%%",
      updatedAt: "2026-10-13T02:00:00Z",
    }),
  );
  render(
    createElement(Document, {
      url: docUrl,
      dock: createDock(sessionId),
      assistant: "通用助手",
    }),
  );
  await waitFor(() =>
    expect(logs.some((entry) => entry.event === "chat.doc_open_failed")).toBe(
      true,
    ),
  );
  const log = logs.find((entry) => entry.event === "chat.doc_open_failed");
  expect(log.reason).toBe("decode_failed");
  expect(log.stage).toBe("decode_failed");
  expect(await screen.findByText("无法打开文档")).toBeTruthy();
});

test("综述 DOI 不一致记录 health.article_stale 并保留失败提示", async (t) => {
  const logs = warnings(t);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      doi: "10.9999/other",
      pmid: "1",
      citation: "",
      paragraphs: [],
    }),
  );
  const article = {
    id: 7,
    doi: "10.1002/expected",
    title: "系统综述",
    url: "https://example.test/review",
    date: "2026-01-01",
    category: "妊娠",
  };
  await expect(
    loadArchived(article, new AbortController().signal),
  ).rejects.toThrow("综述已更新");
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({
    event: "health.article_stale",
    articleId: 7,
  });
});

test("新建日记回显不一致记录 diary.save_conflict_local", async (t) => {
  const logs = warnings(t);
  const date = "2026-10-13";
  const note = { date, content: "原文", version: "a".repeat(32) };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) =>
    init.method === "POST"
      ? Response.json({ ...note, id: 43, content: "别处内容", date })
      : Response.json({ note }),
  );
  render(
    createElement(DiaryPage, {
      kind: "entry",
      date,
      active: true,
      onClose() {},
      onUnauthorized() {},
    }),
  );
  const body = await screen.findByLabelText("日记正文");
  fireEvent.change(body, { target: { value: "private-body" } });
  fireEvent.click(screen.getByRole("button", { name: "关闭日记" }));
  await waitFor(() =>
    expect(
      logs.some((entry) => entry.event === "diary.save_conflict_local"),
    ).toBe(true),
  );
  expect(
    logs.find((entry) => entry.event === "diary.save_conflict_local").date,
  ).toBe(date);
});
