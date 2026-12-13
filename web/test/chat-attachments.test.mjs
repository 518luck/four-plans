import { test } from "node:test";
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
