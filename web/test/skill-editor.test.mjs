// @vitest-environment node
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  SKILL_PACKAGE_MAX_FILES,
} from "../../shared/contracts.ts";
import {
  MAIN,
  addEntry,
  groupSkillFiles,
  moveEntry,
  openPackage,
  packFiles,
  readContent,
  removeEntry,
  uploadEntries,
} from "../src/skillFiles.ts";
import { importAiChatSkill, loadSkillPackage } from "../src/api.ts";

const markdown =
  "\uFEFF---\r\nname: writer\r\ndescription: 全文写作\r\nlicense: MIT\r\n---\r\n直接写完整文章。\r\n";
const resource = (path, content) => ({
  path,
  base64: Buffer.from(content).toString("base64"),
});
const skill = {
  markdown,
  files: [
    resource("references/style.md", "\uFEFF写作风格\r\n"),
    resource("assets/图.png", [137, 80, 78, 71, 0, 255]),
    resource("scripts/count.py", "print('字数')\n"),
    resource("agents/openai.yaml", ""),
  ],
};

test("the editor preserves untouched Markdown, UTF-8, empty files and binary assets while editing text", () => {
  const entries = openPackage(skill);
  assert.equal(entries.get("references/style.md"), "\uFEFF写作风格\r\n");
  assert.equal(entries.get("agents/openai.yaml"), "");
  assert.ok(entries.get("assets/图.png") instanceof Uint8Array);
  assert.deepEqual(packFiles(entries), skill);
  entries.set(MAIN, markdown + "参考新版风格。\n");
  entries.set("references/style.md", "开篇提出问题。");
  addEntry(entries, "references/示例/样例.md", "示例");
  addEntry(entries, "empty", null);
  assert.deepEqual(packFiles(entries), {
    markdown: markdown + "参考新版风格。\n",
    files: [
      resource("references/style.md", "开篇提出问题。"),
      ...skill.files.slice(1),
      resource("references/示例/样例.md", "示例"),
    ],
  });
});

test("the file tree pins SKILL.md and shows only direct children in each folder", () => {
  const entries = openPackage(skill);
  addEntry(entries, "02.txt", "");
  addEntry(entries, "references/更多/示例.md", "");
  addEntry(entries, "references/empty", null);
  const tree = groupSkillFiles(entries);
  assert.deepEqual(tree.get(""), [
    MAIN,
    "02.txt",
    "agents",
    "assets",
    "references",
    "scripts",
  ]);
  assert.deepEqual(tree.get("references/"), [
    "references/empty",
    "references/style.md",
    "references/更多",
  ]);
  assert.deepEqual(tree.get("references/更多/"), ["references/更多/示例.md"]);
});

test("moving a folder and deleting a subtree keeps similarly named siblings intact", () => {
  const entries = openPackage(skill);
  addEntry(entries, "references/a/b.txt", "example");
  addEntry(entries, "references-extra/test.md", "other");
  const moved = moveEntry(entries, "references", "docs/参考");
  assert.equal(moved.get("docs/参考/a/b.txt"), "example");
  assert.equal(
    moved.get("docs/参考/style.md"),
    entries.get("references/style.md"),
  );
  const renamed = moveEntry(moved, "docs/参考/style.md", "style.md");
  const removed = removeEntry(renamed, "docs");
  assert.equal(removed.get("style.md"), entries.get("references/style.md"));
  assert.equal(removed.get("references-extra/test.md"), "other");
  assert.equal(removed.has("docs/参考/a/b.txt"), false);
  assert.equal(removed.has("references"), false);
});

test("invalid paths and name collisions cannot replace files or remove the entry point", () => {
  const entries = openPackage(skill);
  for (const path of [
    "",
    "/absolute",
    "../file",
    "./test",
    "a//b",
    "a\\b",
    "x/",
    "C:/x",
    "x\0",
    "a".repeat(1025),
    MAIN,
    "more/SKILL.md",
    "references",
    "references/style.md",
    "references/style.md/file",
  ]) {
    assert.throws(() => addEntry(entries, path, "test"), Error, path);
  }
  assert.throws(() => removeEntry(entries, MAIN));
  assert.throws(() => moveEntry(entries, MAIN, "other"));
  assert.throws(() => moveEntry(entries, "assets", "scripts"));
  assert.throws(() => moveEntry(entries, "assets", "assets/nested"));
  assert.throws(() =>
    moveEntry(entries, "references/style.md", "scripts/count.py"),
  );
  assert.deepEqual(packFiles(entries), skill);
});

test("uploads target the selected directory and replacements keep the original path", async () => {
  const entries = openPackage(skill);
  const photo = new File([new Uint8Array([0, 128, 255])], "new.png");
  const text = new File(["新模板"], "blog.md");
  const additions = await uploadEntries(entries, [photo, text], "assets/");
  assert.equal(additions.get("assets/blog.md"), "新模板");
  assert.deepEqual(
    additions.get("assets/new.png"),
    new Uint8Array([0, 128, 255]),
  );
  const replaced = await uploadEntries(
    entries,
    [photo],
    "assets/",
    "assets/图.png",
  );
  assert.deepEqual(
    replaced.get("assets/图.png"),
    additions.get("assets/new.png"),
  );
  assert.equal(replaced.has("assets/new.png"), false);
  await assert.rejects(
    uploadEntries(entries, [photo, photo], "assets/"),
    /同名/,
  );
  await assert.rejects(uploadEntries(entries, [text], "", MAIN));
  assert.deepEqual(packFiles(entries), skill);
});

test("package limits include the main document, multibyte text and binary files", async () => {
  const entries = openPackage({ markdown, files: [] });
  entries.set(
    "text.md",
    "字".repeat(Math.ceil(AI_CHAT_SKILL_FILE_MAX_BYTES / 3)),
  );
  assert.throws(() => packFiles(entries), /1 MB/);
  entries.delete("text.md");
  const bytes = new Uint8Array(AI_CHAT_SKILL_FILE_MAX_BYTES);
  assert.deepEqual(readContent(bytes), bytes);
  await assert.rejects(
    uploadEntries(entries, [new File([bytes, "x"], "x")], ""),
    /1 MB/,
  );
  const big = new File([bytes], "big.bin");
  for (let i = 0; i < 5; i++) entries.set(i + ".bin", bytes);
  await assert.rejects(uploadEntries(entries, [big], ""), /6 MB/);
  await uploadEntries(entries, [big], "", "0.bin");
  entries.set("5.bin", bytes);
  assert.throws(() => packFiles(entries), /6 MB/);
  for (let i = 0; i < SKILL_PACKAGE_MAX_FILES; i++) entries.set(i + ".bin", "");
  assert.throws(() => packFiles(entries), /256/);
});

test("new and edited packages identify the save target separately from reviewed imports", async (t) => {
  const calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (path, options) => {
    calls.push([path, options.body && JSON.parse(options.body)]);
    return Response.json(skill);
  });
  const saved = await loadSkillPackage("writer", new AbortController().signal);
  await importAiChatSkill(saved, null);
  await importAiChatSkill(saved, "writer");
  const renamed = {
    ...saved,
    markdown: markdown.replace("name: writer", "name: author"),
  };
  await importAiChatSkill(renamed, "writer");
  await importAiChatSkill(saved);
  assert.deepEqual(calls, [
    ["/api/chat/skills/package?name=writer", undefined],
    ["/api/chat/skills", { ...skill, originalName: null }],
    ["/api/chat/skills", { ...skill, originalName: "writer" }],
    ["/api/chat/skills", { ...renamed, originalName: "writer" }],
    ["/api/chat/skills", skill],
  ]);
});
