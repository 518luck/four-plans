// @vitest-environment node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "vitest";
import { build } from "vite";

const root = resolve(import.meta.dirname, "..");

test("生产构建只在进入对应功能时加载大模块", async () => {
  // 用实际输出的静态依赖验证分包。源码里的 import() 也可能被公共包重新带入首屏。
  const { output } = await build({
    root,
    logLevel: "silent",
    build: { write: false, reportCompressedSize: false },
  });
  const chunks = new Map(
    output
      .filter((file) => file.type === "chunk")
      .map((file) => [file.fileName, file]),
  );

  function initialFiles(component) {
    const entry = [...chunks.values()].find((chunk) =>
      chunk.moduleIds.some((id) => id.endsWith("/src/" + component + ".tsx")),
    );
    assert.ok(entry, component);
    const files = new Set();
    function visit(chunk) {
      if (files.has(chunk)) return;
      files.add(chunk);
      for (const dep of chunk.imports) visit(chunks.get(dep));
    }
    visit(entry);
    return files;
  }

  function excludes(component, pattern) {
    const modules = [...initialFiles(component)].flatMap(
      (chunk) => chunk.moduleIds,
    );
    assert.deepEqual(
      modules.filter((id) => pattern.test(id)),
      [],
      component,
    );
  }

  // 入口现在需要 11 个脚本。留出增长空间，同时防止图标和控件又拆成几十个请求。
  const scripts = initialFiles("App").size;
  assert.ok(scripts <= 20, `入口需要 ${scripts} 个脚本`);
  excludes(
    "App",
    /\/(three|@deepseek-ai|@milkdown|@rc-component\/picker|@vant\/area-data)\//,
  );
  excludes(
    "AiChatPage",
    /\/(ChatMorePanel|DiaryPage|DatePicker|TrajectoryView)\.tsx$/,
  );
  for (const page of [
    "RecurringPanel",
    "PlanReviewPanel",
    "TaskEditor",
    "QuitSmokingPanel",
  ])
    excludes(page, /\/(DatePicker|DiaryMarkdownEditor)\.tsx$/);
  excludes("AiChatPage", /\/dsh-api-session-controller\//);
  excludes("AiChatPage", /\/@codemirror\/language-data\//);
  for (const chunk of chunks.values())
    assert.doesNotMatch(chunk.code, /window\.__ModuleLoader__/, chunk.fileName);
  excludes("HealthPage", /\/HealthReading\.tsx$/);
  excludes("DatePicker", /\/@rc-component\/picker\/\w+\/PickerPanel\//);
  excludes("SavingsPage", /\/(echarts|zrender)\//);
  for (const page of ["BlogPage", "DiaryPage"])
    excludes(page, /\/DiaryMarkdownEditor\.tsx$/);
  excludes(
    "LifeMapPage",
    /\/(MapCanvas|FestivalCalendar|FlagDialog|PlaceDialog)\.tsx$/,
  );

  for (const { fileName } of output)
    if (fileName.startsWith("assets/"))
      assert.match(fileName, /-[\w-]{8}\.\w+$/);
});

test("只对文件名含内容哈希的资源目录开启长缓存", async () => {
  const headers = await readFile(resolve(root, "public/_headers"), "utf8");
  const immutable = headers
    .split(/\n\s*\n/)
    .filter((rule) => rule.includes("immutable"))
    .map((rule) => rule.split("\n")[0])
    .sort();
  assert.deepEqual(immutable, ["/assets/*", "/quit-thumbnails/*"]);
});
