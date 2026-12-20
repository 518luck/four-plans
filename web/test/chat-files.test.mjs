import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loadArtifact,
  replyFiles,
  saveArtifact,
} from "../src/chatFiles/artifacts.ts";

const id = "a".repeat(32);
const base = "/api/chat/artifacts/" + id;
const url = (name) => base + "/" + encodeURIComponent(name);
const link = (name) => "[" + name + "](" + url(name) + ")";

test("编辑文件沿用打开时的版本，连续保存用上次回执，冲突时不重复写入", async (t) => {
  const path = url("计划.docx");
  const sent = [];
  t.mock.method(globalThis, "fetch", async (target, options) => {
    assert.equal(target, path);
    if (options.method !== "PUT")
      return new Response("原文", { headers: { ETag: '"1"' } });
    sent.push(options.headers["If-Match"]);
    if (sent.length > 1)
      return Response.json({ error: "文件已修改" }, { status: 412 });
    return new Response(null, { status: 204, headers: { ETag: '"2"' } });
  });
  const original = await loadArtifact(path, new AbortController().signal);
  const data = new TextEncoder().encode("改稿").buffer;
  const saved = await saveArtifact(path, data, original.etag);
  assert.equal(saved.data, data);
  await assert.rejects(saveArtifact(path, data, saved.etag), { status: 412 });
  assert.deepEqual(sent, ['"1"', '"2"']);
});

test("文件页签只收录同一条助手回复的交付文件，保留文件顺序和中文名称", () => {
  const names = ["读书会.docx", "执行单.PDF", "方案-v2.pptx", "预算.1.xlsx"];
  const content =
    [...names, "其他.md", "预算.1.xlsx"].map(link).join(" · ") +
    " · [打包下载 ZIP](" +
    base +
    ")";
  const files = replyFiles({ id, role: "assistant", content });
  assert.deepEqual(
    files.map((file) => file.name),
    names,
  );
  assert.deepEqual(
    files.map((file) => file.url),
    names.map(url),
  );
  assert.deepEqual(
    files.map((file) => file.format),
    ["docx", "pdf", "pptx", "xlsx"],
  );
  assert.deepEqual(replyFiles({ id, role: "user", content }), []);
  assert.deepEqual(
    replyFiles({ id: "b".repeat(24), role: "assistant", content }),
    [],
  );
});

test("外部地址、不同名链接和路径不进入文件面板", () => {
  const content = [
    "[doc.docx](https://example.com" + url("doc.docx") + ")",
    "[a.pdf](" + url("b.pdf") + ")",
    "[a.xlsx](" + url("a.xlsx") + "?x=1)",
    link("../a.docx"),
    link("a.xls"),
    link("slides.ppt"),
    link("test.png"),
  ].join(" · ");
  assert.deepEqual(replyFiles({ id, role: "assistant", content }), []);
});
