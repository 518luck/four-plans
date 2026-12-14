import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { prepareHealthBooks } from "../scripts/prepareHealthBooks.mjs";
import { chineseOriginals, handbook } from "../src/healthLibrary.ts";

const article = { title: "标题", date: "日期", sections: [{ body: "正文" }] };
const urls = [...chineseOriginals].filter((url) => url !== handbook);

async function localLibrary(t) {
  const dir = await mkdtemp(join(tmpdir(), "health-books-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = pathToFileURL(join(dir, "books.json"));
  const books = Object.fromEntries(urls.map((url) => [url, article]));
  books[handbook] = Array.from({ length: 66 }, (_, i) => ({
    entry: i + 1,
    text: `${i + 1}. 条目`,
  }));
  return { file, books };
}

test("a complete offline library excludes retired URLs from the Worker bundle", async (t) => {
  const { file, books } = await localLibrary(t);
  const fetch = t.mock.method(globalThis, "fetch", () =>
    assert.fail("offline"),
  );
  await writeFile(file, JSON.stringify({ ...books, retired: article }));
  await prepareHealthBooks(file);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), books);
  await prepareHealthBooks(file);
  assert.equal(fetch.mock.callCount(), 0);
});

test("only missing or unreadable articles are downloaded", async (t) => {
  const { file, books } = await localLibrary(t);
  const cached = {
    ...books,
    [urls[0]]: {},
    [urls[1]]: { ...article, sections: [] },
    [urls[2]]: { ...article, sections: [{ body: "<p>&nbsp;</p>" }] },
    [urls[3]]: { ...article, date: " " },
  };
  delete cached[urls[4]];
  await writeFile(file, JSON.stringify(cached));
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        '<h1 class="qa-details__title">标题</h1><span>日期</span><div class="sf-accordion__panel">正文</div>',
      ),
  );
  await prepareHealthBooks(file);
  assert.deepEqual(
    fetch.mock.calls.map((call) => call.arguments[0]).sort(),
    urls.slice(0, 5).sort(),
  );
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), books);
});

test("an incomplete handbook cannot ship and a failed download leaves the file intact", async (t) => {
  const { file, books } = await localLibrary(t);
  books[handbook][30].entry = 30;
  const original = JSON.stringify(books);
  await writeFile(file, original);
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, handbook);
    return new Response(null, { status: 503 });
  });
  await assert.rejects(prepareHealthBooks(file), /HTTP 503/);
  assert.equal(await readFile(file, "utf8"), original);
});

test("a malformed library is never overwritten", async (t) => {
  const { file } = await localLibrary(t);
  t.mock.method(globalThis, "fetch", () => assert.fail("offline"));
  await writeFile(file, "[]");
  await assert.rejects(prepareHealthBooks(file), /books.json/);
  assert.equal(await readFile(file, "utf8"), "[]");
});

test("a downloaded article needs a non-empty title before saving", async (t) => {
  const { file, books } = await localLibrary(t);
  delete books[urls[0]];
  const original = JSON.stringify(books);
  await writeFile(file, original);
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        '<h1 class="qa-details__title"> </h1><span>日期</span><div class="sf-accordion__panel">正文</div>',
      ),
  );
  await assert.rejects(prepareHealthBooks(file), /无法识别/);
  assert.equal(await readFile(file, "utf8"), original);
});
