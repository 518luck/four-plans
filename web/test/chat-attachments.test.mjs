// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  attachLongPaste,
  attachmentError,
} from "../../shared/chatAttachments.mts";

test("长粘贴按字符或行数创建附件，保留短文本和普通换行", () => {
  assert.equal(attachLongPaste("🙂".repeat(1999)), false);
  assert.equal(attachLongPaste("汉".repeat(2000)), true);
  assert.equal(attachLongPaste("一\r\n".repeat(10) + "二"), false);
  assert.equal(attachLongPaste("一\n".repeat(11) + "二"), true);
  assert.equal(attachLongPaste("\n".repeat(50)), false);
});
test("文本附件合计按 UTF-8 字节限制，允许相同文件名", () => {
  const file = { name: "笔记.md", text: "汉".repeat(87000) };
  assert.equal(attachmentError([file, file]), "");
  assert.match(attachmentError([file, file, file]), /512 KB/);
});

test("附件识别图片、办公文档和代码，校验每条消息的图像上限", async () => {
  const { fileKind, maxImageLength, maxPages } =
    await import("../../shared/chatAttachments.mts");
  for (const ext of ["PNG", "jpg", "jpeg", "gif", "bmp", "webp"])
    assert.equal(fileKind("图." + ext), "image");
  for (const ext of ["csv", "tsv", "XLS", "xlsx"])
    assert.equal(fileKind("表." + ext), "table");
  for (const ext of [
    "js",
    "ts",
    "py",
    "yml",
    "xml",
    "yaml",
    "json",
    "log",
    "jsonl",
    "go",
  ])
    assert.equal(fileKind("配置." + ext), "text");
  assert.equal(fileKind("notes.docx"), "word");
  assert.equal(fileKind("report.pdf"), "pdf");
  const image = { mimeType: "image/jpeg", data: "x" };
  const pdf = { name: "扫描.pdf", text: "第 1 页", images: [image] };
  assert.equal(attachmentError([pdf]), "");
  assert.match(
    attachmentError([{ ...pdf, images: Array(maxPages + 1).fill(image) }]),
    /40/,
  );
  assert.match(
    attachmentError([
      { ...pdf, images: [{ ...image, data: "A".repeat(maxImageLength + 1) }] },
    ]),
    /过大/,
  );
  assert.ok(attachmentError([{ ...pdf, name: "a.txt" }]));
  assert.ok(attachmentError([{ ...pdf, name: "a.exe" }]));
});

test("导入 CSV 和 Excel 保留工作表、行号、列名及前导零", async () => {
  const { importChatFile } = await import("../src/chatFileImport.ts");
  const { utils, write } = await import("@e965/xlsx");
  const csv = await importChatFile(
    new File(['编号,备注\n001,"a,b"'], "预算.csv"),
  );
  assert.match(csv.text, /2\tA=001\tB=a,b/);
  for (const bookType of ["xls", "xlsx"]) {
    const workbook = utils.book_new();
    for (const name of ["明细", "合计"])
      utils.book_append_sheet(
        workbook,
        utils.aoa_to_sheet([["月份", "预算"], [], ["三月", 350]]),
        name,
      );
    const result = await importChatFile(
      new File(
        [write(workbook, { bookType, type: "array" })],
        "表." + bookType,
      ),
    );
    assert.match(
      result.text,
      /工作表：明细\n1\tA=月份\tB=预算\n3\tA=三月\tB=350\n工作表：合计/,
    );
  }
  const code = await importChatFile(new File(["x = 42\n"], "answer.py"));
  assert.equal(code.text, "x = 42\n");
  await assert.rejects(
    importChatFile(new File(["invalid"], "reject.exe")),
    /不支持/,
  );
});
