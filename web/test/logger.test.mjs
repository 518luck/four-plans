import assert from "node:assert/strict";
import { test } from "node:test";
import * as logging from "../../shared/logger.ts";

const { errorFields, redactLogText } = logging;

test("保留数据库的原始描述、错误码和调用栈，遮盖 SQL 内的值", () => {
  for (const code of ["SQLITE_ERROR", "SQLITE_CONSTRAINT"]) {
    const error = new Error(
      "D1_ERROR: no such table: tasks; SELECT * FROM tasks WHERE title = '敏感计划''正文': " +
        code,
    );
    error.stack = error + "\n    at read (worker.js:18:4)";
    const fields = errorFields(error);
    assert.equal(fields.sourceCode, code);
    assert.equal(fields.location, "worker.js:18:4");
    assert.match(fields.message, /^D1_ERROR: no such table: tasks/);
    assert.ok(fields.stack.endsWith("\n    at read (worker.js:18:4)"));
    assert.doesNotMatch(JSON.stringify(fields), /敏感计划|正文/);
  }
});

test("外层异常以及每一层 cause 都保留原始消息和全部栈帧", () => {
  const cause = Object.assign(new TypeError("socket closed"), {
    code: "ECONNRESET",
  });
  cause.stack = "read@https://private.test/account/request.ts?t=private:3:8";
  const middle = new Error("Connection lost", { cause });
  middle.stack = "Error: Connection lost\n    at stream (chat.ts:3:19)";
  const outer = new Error("生成失败", { cause: middle });
  outer.stack =
    "    at render (https://private.test/ui/Editor.tsx?v=private:12:4)\n    at retry (runner.ts:1:2)";
  outer.name = "GenerationError";
  const fields = errorFields(outer);
  assert.equal(fields.errorType, "GenerationError");
  assert.equal(fields.message, "生成失败");
  assert.equal(fields.location, "Editor.tsx:12:4");
  assert.match(
    fields.stack,
    /at render .*Editor\.tsx:12:4\)\n    at retry \(runner\.ts:1:2\)/,
  );
  assert.equal(fields.cause.message, middle.message);
  assert.equal(fields.cause.stack, middle.stack);
  assert.equal(fields.cause.cause.message, "socket closed");
  assert.match(fields.cause.cause.stack, /read@.*request\.ts:3:8/);
  assert.equal(fields.causeType, "TypeError");
  assert.equal(fields.causeLocation, "request.ts:3:8");
  assert.equal(fields.sourceCode, "ECONNRESET");
  assert.doesNotMatch(JSON.stringify(fields), /private|https|account/);
});

test("不加改写地保留供应商诊断，嵌套的凭证和请求隐私逐项遮盖", () => {
  const diagnostic = {
    message: "Your account has insufficient balance.",
    type: "insufficient_quota",
    code: "insufficient_quota",
  };
  const original = JSON.stringify({ error: diagnostic }, null, 2);
  assert.equal(redactLogText(original), original);
  const text = redactLogText(
    JSON.stringify({
      error: diagnostic,
      request_id: "req-123",
      context: {
        authorization: "Bearer sensitive",
        api_key: "sensitive",
        apiKey: "sensitive",
        accessToken: "sensitive",
        cookie: "sid=sensitive",
        password: "sensitive password",
        secret: "sensitive",
        headers: { "X-Custom": "sensitive" },
        messages: [{ role: "user", content: "sensitive" }],
        files: [{ name: "sensitive" }],
        log: ["sensitive"],
        commands: ["sensitive"],
        inputs: { text: "sensitive" },
      },
    }),
  );
  assert.deepEqual(JSON.parse(text).error, diagnostic);
  assert.equal(JSON.parse(text).request_id, "req-123");
  assert.doesNotMatch(text, /sensitive/);
});

test("纯文本、堆栈和 JSON 报错中的凭证、WebHook、用户值全部遮盖", () => {
  const raw = [
    "HTTP 429: quota exceeded; current API Key: sk-private-key",
    "Authorization: Bearer private-secret",
    "Cookie: sid=private; auth=private-token",
    "password='private password' invalid",
    "https://open.feishu.cn/open-apis/bot/v2/hook/private?id=private",
    "name@private.test",
    "Failure for an opaque credential and 我的日记正文",
  ].join("\n");
  const secrets = ["opaque credential", "我的日记正文"];
  const fields = errorFields(new Error(raw), secrets);
  assert.match(fields.message, /HTTP 429: quota exceeded/);
  assert.match(fields.stack, /HTTP 429: quota exceeded/);
  const json = JSON.parse(
    redactLogText(JSON.stringify({ error: { message: raw } }), secrets),
  );
  assert.equal(json.error.message, fields.message);
  assert.doesNotMatch(
    JSON.stringify([fields, json]),
    /private|opaque credential|我的日记正文/,
  );
});

test("保留非 Error 报错、循环原因、AggregateError 的多条底层失败", () => {
  const e = new Error("invalid encoding");
  e.cause = e;
  const wrapped = new AggregateError(
    [
      e,
      { message: "upload rejected", apiKey: "private-key" },
      "failed to fetch",
    ],
    "文件未提交",
    { cause: "downstream offline" },
  );
  const fields = errorFields(wrapped);
  assert.equal(fields.message, "文件未提交");
  assert.equal(fields.cause.message, "downstream offline");
  assert.equal(fields.errors[0].message, "invalid encoding");
  assert.match(fields.errors[1].message, /upload rejected/);
  assert.equal(fields.errors[2].message, "failed to fetch");
  assert.doesNotMatch(JSON.stringify(fields), /private/);
});

test("JSON 与图表解析错误保留原诊断和行号，隐藏解析器回显的用户正文", () => {
  assert.throws(
    () => JSON.parse("私密日记\n第二行"),
    (e) => {
      const fields = errorFields(e);
      assert.match(fields.message, /Unexpected token/);
      assert.doesNotMatch(JSON.stringify(fields), /私密日记/);
      return true;
    },
  );
  const err = new Error(
    "Parse error on line 3:\n...私密日记\n----------^\nExpecting 'SEMI', got 'EOF'",
  );
  const fields = errorFields(err);
  assert.match(fields.message, /Parse error on line 3/);
  assert.match(fields.message, /Expecting 'SEMI', got 'EOF'/);
  assert.doesNotMatch(JSON.stringify(fields), /私密日记/);
});

test("保留诊断中的套餐名、单词、数字及供应商的 text，已知长密钥优先遮盖", () => {
  const detail =
    "HTTP 403: Basic plan does not support model x. Retry after 10 seconds.";
  const body = JSON.stringify({ error: { text: detail } });
  assert.equal(redactLogText(body, ["a", "1", "ok"]), body);
  assert.equal(
    redactLogText("invalid opaque-key-more", ["opaque-key", "opaque-key-more"]),
    "invalid [REDACTED]",
  );
});

test("带前缀、嵌套和截断的 JSON 同样遮盖用户原文及凭证", () => {
  for (const text of [
    '[HTTP 400] {"error":{"message":"unavailable","prompt":"secret phrase"}}',
    '{"prompt":"secret phrase", "message":"unavailable"',
    '{"message":"unavailable","password":"secret phrase',
    JSON.stringify({
      message:
        'unavailable: {"prompt":"secret phrase","api_key":"secret phrase"}',
    }),
    '{"error":{"message":"unavailable","data":{"text":"secret phrase","user_id":"secret phrase","phone_number":"secret phrase","audio":"secret phrase"}}}',
    "unavailable，手机号 13812345678，密码：secret-phrase，邮箱 customer@example.com。",
  ]) {
    const fields = errorFields(new Error(text));
    assert.match(fields.message, /unavailable/);
    assert.doesNotMatch(JSON.stringify(fields), /secret|13812345678|customer/);
  }
});

test("精确指定的隐私正文即使是完整 JSON 也不在日志中展开", () => {
  const body = '{"触发原因":"私人文字"}';
  assert.equal(
    redactLogText("发生错误 " + body, [body]),
    "发生错误 [REDACTED]",
  );
});

test("匿名 async 栈帧保留脚本和行列号，业务码不会冒充底层错误码", () => {
  const failure = Object.assign(new Error("模型调用失败"), {
    code: "ai_failed",
  });
  failure.stack =
    "Error: 模型调用失败\n    at async file:///private/tmp/worker/index.js:184330:17\n    at async file:///Users/private/src/main.ts:12:7";
  const fields = errorFields(failure);
  assert.equal(fields.code, "ai_failed");
  assert.equal(fields.sourceCode, undefined);
  assert.equal(
    fields.stack,
    "Error: 模型调用失败\n    at async index.js:184330:17\n    at async main.ts:12:7",
  );
  assert.equal(fields.location, "index.js:184330:17");
});
