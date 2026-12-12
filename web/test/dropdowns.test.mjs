import assert from "node:assert/strict";
import { glob, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parseSync, Visitor } from "vite";

test("下拉框统一使用项目组件", async () => {
  const src = resolve(import.meta.dirname, "../src");
  const violations = [];
  for await (const file of glob("**/*.{jsx,tsx}", { cwd: src })) {
    const source = await readFile(join(src, file), "utf8");
    const { program } = parseSync(file, source);
    new Visitor({
      JSXOpeningElement({ name, start }) {
        if (["select", "datalist", "NativeSelect"].includes(name.name)) {
          const line = source.slice(0, start).split("\n").length;
          violations.push(`${file}:${line} <${name.name}>`);
        }
      },
    }).visit(program);
  }
  assert.deepEqual(
    violations,
    [],
    "下拉框请使用 SelectField、Select 或 DropdownMenu",
  );
});
