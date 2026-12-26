import assert from "node:assert/strict";
import { test } from "node:test";
import { errorFields } from "../../shared/logger.ts";

test("同一行抛出的 D1 异常保留数据库错误码，不记录 SQL 和原始消息", () => {
  for (const code of ["SQLITE_ERROR", "SQLITE_CONSTRAINT"]) {
    const error = new Error("D1_ERROR: private-sql: " + code);
    error.stack = error + "\n    at read (worker.js:18:4)";
    const fields = errorFields(error);
    assert.equal(fields.sourceCode, code);
    assert.equal(fields.location, "worker.js:18:4");
    assert.doesNotMatch(JSON.stringify(fields), /private|D1_ERROR/);
  }
});

test("包装异常保留源头的类型、错误码和位置，省略自定义名称、文件路径和查询参数", () => {
  const cause = Object.assign(new TypeError("private-body"), {
    code: "ECONNRESET",
  });
  cause.stack = "read@https://private.test/account/request.ts?t=private:3:8";
  const outer = new Error("private-outer", {
    cause: new Error("private-middle", { cause }),
  });
  outer.stack =
    "    at render (https://private.test/ui/Editor.tsx?v=private:12:4)";
  outer.name = "private-name";
  outer.code = "private-code";
  const fields = errorFields(outer);
  assert.equal(fields.errorType, "Error");
  assert.equal(fields.location, "Editor.tsx:12:4");
  assert.equal(fields.causeType, "TypeError");
  assert.equal(fields.causeLocation, "request.ts:3:8");
  assert.equal(fields.sourceCode, "ECONNRESET");
  assert.doesNotMatch(JSON.stringify(fields), /private|https|account/);
});

test("循环引用和非异常值均不会写出原文或影响错误处理", () => {
  const e = new Error("private: SQLITE_PRIVATE");
  e.cause = e;
  e.code = "SQLITE_PRIVATE";
  assert.doesNotMatch(JSON.stringify(errorFields(e)), /private/i);
  assert.deepEqual(errorFields("private"), { errorType: "unknown" });
});
