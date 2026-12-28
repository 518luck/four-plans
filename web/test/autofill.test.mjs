// @vitest-environment node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "vitest";
import { parseSync, Visitor } from "vite";

test("文章标题输入框使用固定字段名并关闭浏览器自动填充", async () => {
  const source = await readFile(
    resolve(import.meta.dirname, "../src/BlogEditor.tsx"),
    "utf8",
  );
  const { program } = parseSync("BlogEditor.tsx", source);
  let attributes = null;
  new Visitor({
    JSXOpeningElement(node) {
      if (node.name.name !== "Textarea") return;
      const value = (name) =>
        node.attributes.find((attr) => attr.name?.name === name)?.value?.value;
      if (value("aria-label") === "文章标题")
        attributes = {
          id: value("id"),
          name: value("name"),
          autoComplete: value("autoComplete"),
        };
    },
  }).visit(program);

  assert.deepEqual(attributes, {
    id: "blog-title",
    name: "blog-title",
    autoComplete: "off",
  });
});

test("共享 Input 默认关闭自动填充，显式属性可以覆盖", async () => {
  const source = await readFile(
    resolve(import.meta.dirname, "../src/components/ui/input.tsx"),
    "utf8",
  );
  const { program } = parseSync("input.tsx", source);
  let attributes = null;
  new Visitor({
    JSXOpeningElement(node) {
      if (node.name.name === "InputPrimitive") attributes = node.attributes;
    },
  }).visit(program);
  assert(attributes);
  const index = (name) =>
    attributes.findIndex((attr) => attr.name?.name === name);
  const spread = attributes.findIndex(
    (attr) => attr.type === "JSXSpreadAttribute",
  );
  assert.equal(attributes[index("autoComplete")]?.value?.value, "off");
  assert(index("autoComplete") < spread, "默认值须在 {...props} 前");
});
