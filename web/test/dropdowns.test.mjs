// @vitest-environment node
import assert from "node:assert/strict";
import { glob, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "vitest";
import { parseSync, Visitor } from "vite";

const nativePickers = [
  "date",
  "datetime-local",
  "month",
  "week",
  "time",
  "color",
];

test("下拉框和弹出式选择器统一使用项目组件", async () => {
  const src = resolve(import.meta.dirname, "../src");
  const violations = [];
  for await (const file of glob("**/*.{jsx,tsx}", { cwd: src })) {
    const source = await readFile(join(src, file), "utf8");
    const { program } = parseSync(file, source);
    new Visitor({
      ImportDeclaration({ source: module }) {
        if (
          file !== "DatePicker.tsx" &&
          /^(?:@rc-component\/picker|react-day-picker)(?:\/|$)/.test(
            module.value,
          )
        ) {
          violations.push(`${file} 请通过 DatePicker 使用日历和时间面板`);
        }
      },
      JSXOpeningElement({ name, attributes, start }) {
        let tag = name.name;
        if (["input", "Input", "InputGroupInput"].includes(tag)) {
          const type = attributes.find(
            (attr) => attr.name?.name === "type",
          )?.value;
          const value = type?.expression?.value ?? type?.value;
          if (!nativePickers.includes(value)) return;
          tag += ` type="${value}"`;
        } else if (!["select", "datalist", "NativeSelect"].includes(tag))
          return;
        const line = source.slice(0, start).split("\n").length;
        violations.push(`${file}:${line} <${tag}>`);
      },
    }).visit(program);
  }
  assert.deepEqual(
    violations,
    [],
    "请使用项目的下拉框、日期、时间或颜色选择组件，避免弹出系统菜单",
  );
});
