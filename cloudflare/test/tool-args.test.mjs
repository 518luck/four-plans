import assert from "node:assert/strict";
import { test } from "vitest";
import { Validator } from "@cfworker/json-schema";
import { ToolArgsError } from "@deepseek-ai/dsh-tools";
import { formatToolArgumentViolations } from "../src/agent/toolArgs.ts";

function validate(schema, value) {
  const result = new Validator(schema, "2019-09", false).validate(value);
  assert.equal(result.valid, false);
  return formatToolArgumentViolations(schema, result.errors);
}

test("工具参数违规按字段路径和失败约束逐条列出", () => {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["files", "title"],
    properties: {
      title: {
        type: "string",
        minLength: 2,
        maxLength: 5,
        pattern: "^[a-z]+$",
      },
      files: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "content"],
          properties: {
            name: { type: "string", pattern: "^[a-z]+$" },
            content: { type: "string" },
          },
        },
      },
      keep: { type: "array", items: { type: "string" }, uniqueItems: true },
      limit: { type: "integer", minimum: 1, maximum: 10 },
      mode: { type: "string", enum: ["a", "b"] },
    },
  };
  const actual = validate(schema, {
    title: "X",
    files: [{ name: "ok" }, { name: "Bad", content: 3, extra: true }],
    keep: ["a", "a"],
    limit: 0,
    mode: "c",
    bogus: true,
  });
  assert.deepEqual(actual, [
    '"title" must have at least 2 characters',
    '"title" must match pattern "^[a-z]+$"',
    'missing required property "files[0].content"',
    '"files[1].name" must match pattern "^[a-z]+$"',
    '"files[1].content" must be a string',
    '"files[1].extra" is not a declared property (additionalProperties: false)',
    '"keep" items must be unique (duplicate at indexes 0 and 1)',
    '"limit" must be at least 1',
    '"mode" must be one of ["a","b"]',
    '"bogus" is not a declared property (additionalProperties: false)',
  ]);
  const error = new ToolArgsError(actual);
  assert.equal(error.name, "ToolArgsError");
  assert.equal(error.code, "INVALID_ARGS");
  assert.match(error.message, /^invalid arguments: /);
});

test("违规文本不包含非法的原始参数值", () => {
  const schema = {
    type: "object",
    additionalProperties: false,
    properties: { count: { type: "integer", minimum: 1 } },
  };
  const actual = validate(schema, { count: 0 });
  assert.deepEqual(actual, ['"count" must be at least 1']);
});
