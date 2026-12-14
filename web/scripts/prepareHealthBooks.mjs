import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseHTML } from "linkedom";
import { chineseOriginals, handbook } from "../src/healthLibrary.ts";
import { readArticle } from "../src/healthBooks.ts";
import { readHandbook } from "./healthHandbook.ts";

const directory = new URL(
  "../../cloudflare/health-originals/",
  import.meta.url,
);
const file = new URL("books.json", directory);

async function collect(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
  if (url === handbook) return readHandbook(await response.arrayBuffer());
  const { document } = parseHTML(await response.text());
  const article = readArticle(document);
  if (
    !article.date ||
    !article.sections.every((section) => section.body.trim())
  )
    throw new Error(`无法识别原文日期或正文：${url}`);
  return article;
}

// 正文保存在项目的私有目录。已有的书目直接复用，补齐后再写入。
export async function prepareHealthBooks() {
  const books = JSON.parse(
    await readFile(file, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return "{}";
    }),
  );
  const missing = [...chineseOriginals].filter((url) => !books[url]);
  if (!missing.length) return;
  await Promise.all(
    missing.map(async (url) => {
      books[url] = await collect(url);
    }),
  );
  const ordered = Object.fromEntries(
    [...chineseOriginals].map((url) => [url, books[url]]),
  );
  await mkdir(directory, { recursive: true });
  await writeFile(file, JSON.stringify(ordered, null, 2) + "\n");
}

if (import.meta.main) await prepareHealthBooks();
