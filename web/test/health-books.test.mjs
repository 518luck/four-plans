// @vitest-environment node
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, vi } from "vitest";
import timers from "node:timers/promises";
import { cacheHealthBooks } from "../scripts/cacheHealthBooks.mjs";
import { prepareHealthBooks } from "../scripts/prepareHealthBooks.mjs";
import { chineseOriginals, handbook } from "../src/healthLibrary.ts";

const article = [...chineseOriginals].find((url) => url !== handbook);
const html = `<h1 class="qa-details__title">测试标题</h1><span>日期</span>
  <div class="sf-accordion__panel">私有测试正文</div>`;
const secret = randomBytes(32).toString("hex");

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), "health-books-"));
  t.onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return { dir, file: join(dir, "books.json"), cache: join(dir, "books.enc") };
}

async function seed(file, missing) {
  const books = Object.fromEntries(
    [...chineseOriginals]
      .filter((url) => url !== missing)
      .map((url) => [
        url,
        url === handbook
          ? [{ text: "手册" }]
          : { title: "已保存", sections: [{ body: "示例" }] },
      ]),
  );
  await writeFile(file, JSON.stringify(books));
}

test("a clean deployment restores only ciphertext and downloads just new URLs", async (t) => {
  const first = await workspace(t);
  await seed(first.file, article);
  const calls = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(html));
  assert.equal(await cacheHealthBooks(secret, first.dir), true);
  assert.deepEqual(
    calls.mock.calls.map(([url]) => url),
    [article],
  );
  const encrypted = await readFile(first.cache);
  assert.ok(
    !encrypted.includes("私有测试正文") && !encrypted.includes(handbook),
  );

  const next = await workspace(t);
  await copyFile(first.cache, next.cache);
  assert.equal(await cacheHealthBooks(secret, next.dir), false);
  await prepareHealthBooks(next.dir);
  assert.equal(calls.mock.calls.length, 1);
  assert.deepEqual(await readFile(next.file), await readFile(first.file));
  assert.deepEqual(await readFile(next.cache), encrypted);

  const added = "https://www.who.int/zh/test-article";
  chineseOriginals.add(added);
  t.onTestFinished(() => chineseOriginals.delete(added));
  const expanded = await workspace(t);
  await copyFile(first.cache, expanded.cache);
  assert.equal(await cacheHealthBooks(secret, expanded.dir), true);
  assert.deepEqual(
    calls.mock.calls.map(([url]) => url),
    [article, added],
  );
  assert.ok(JSON.parse(await readFile(expanded.file, "utf8"))[added]);

  chineseOriginals.delete(added);
  const reduced = await workspace(t);
  await copyFile(expanded.cache, reduced.cache);
  assert.equal(await cacheHealthBooks(secret, reduced.dir), true);
  assert.deepEqual(await readFile(reduced.file), await readFile(first.file));
  assert.equal(calls.mock.calls.length, 2);
});

test("a timeout and an interrupted response retry the missing book only", async (t) => {
  const { dir, file } = await workspace(t);
  await seed(file, article);
  const wait = vi
    .spyOn(timers, "setTimeout")
    .mockImplementation(async () => {});
  let attempt = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    assert.equal(url, article);
    if (++attempt === 1)
      throw new TypeError("fetch failed", { cause: { code: "ETIMEDOUT" } });
    if (attempt === 2)
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error("reset"));
          },
        }),
      );
    return new Response(html);
  });
  await prepareHealthBooks(dir);
  await prepareHealthBooks(dir);
  assert.equal(attempt, 3);
  assert.deepEqual(
    wait.mock.calls.map((call) => call[0]),
    [1000, 2000],
  );
  assert.equal(
    JSON.parse(await readFile(file, "utf8"))[article].title,
    "测试标题",
  );
});

test("transient HTTP errors stop after three attempts and preserve the old library", async (t) => {
  const { dir, file, cache } = await workspace(t);
  await seed(file, handbook);
  const original = await readFile(file);
  vi.spyOn(timers, "setTimeout").mockImplementation(async () => {});
  const statuses = [408, 429, 503];
  const calls = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async () => new Response(null, { status: statuses.shift() }),
    );
  await assert.rejects(
    cacheHealthBooks(secret, dir),
    (error) =>
      error.message.includes(handbook) && error.message.includes("HTTP 503"),
  );
  assert.equal(calls.mock.calls.length, 3);
  assert.deepEqual(await readFile(file), original);
  await assert.rejects(readFile(cache), { code: "ENOENT" });
});

test("a 404 and an unrecognizable document fail immediately with the source URL", async (t) => {
  const { dir, file } = await workspace(t);
  await seed(file, article);
  const responses = [
    new Response(null, { status: 404 }),
    new Response("<html></html>"),
  ];
  const calls = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => responses.shift());
  for (const reason of ["HTTP 404", "无法识别原文"])
    await assert.rejects(
      prepareHealthBooks(dir),
      (error) =>
        error.message.includes(article) && error.message.includes(reason),
    );
  assert.equal(calls.mock.calls.length, 2);
});

test("without a secret no cache is saved, and a damaged cache cannot supply books", async (t) => {
  const first = await workspace(t);
  await seed(first.file);
  assert.equal(await cacheHealthBooks("", first.dir), false);
  await assert.rejects(readFile(first.cache), { code: "ENOENT" });
  await cacheHealthBooks(secret, first.dir);
  const data = await readFile(first.cache);
  data[data.length - 1] ^= 1;
  const next = await workspace(t);
  await writeFile(next.cache, data);
  const calls = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(null, { status: 404 }));
  await assert.rejects(cacheHealthBooks(secret, next.dir), /HTTP 404/);
  assert.equal(calls.mock.calls.length, chineseOriginals.size);
  await assert.rejects(readFile(next.file), { code: "ENOENT" });
  assert.deepEqual(await readFile(next.cache), data);
});
