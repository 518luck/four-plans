import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseHTML } from "linkedom";
import { chineseOriginals, handbook } from "../src/healthLibrary.ts";
import { readArticle } from "../src/healthBooks.ts";
import { isCompleteHandbook, readHandbook } from "./healthHandbook.ts";

const libraryFile = new URL(
  "../../cloudflare/health-originals/books.json",
  import.meta.url,
);

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isCompleteArticle(article) {
  return (
    hasText(article?.title) &&
    hasText(article.date) &&
    Array.isArray(article.sections) &&
    article.sections.length > 0 &&
    article.sections.every((section) => {
      if (!hasText(section?.body)) return false;
      if (
        section.question !== undefined &&
        typeof section.question !== "string"
      )
        return false;
      const { document } = parseHTML(`<div>${section.body}</div>`);
      return hasText(document.documentElement.textContent);
    })
  );
}

async function collect(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
  if (url === handbook) return readHandbook(await response.arrayBuffer());
  const { document } = parseHTML(await response.text());
  const article = readArticle(document);
  if (!isCompleteArticle(article))
    throw new Error(`无法识别原文标题、日期或正文：${url}`);
  return article;
}

// Worker 会打包整个文件。只复用完整的原文，目录删减时也要重写。
export async function prepareHealthBooks(file = libraryFile) {
  const books = JSON.parse(
    await readFile(file, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return "{}";
    }),
  );
  if (!books || typeof books !== "object" || Array.isArray(books))
    throw new Error("无法识别 books.json 中的书库");
  const missing = [...chineseOriginals].filter((url) =>
    url === handbook
      ? !isCompleteHandbook(books[url])
      : !isCompleteArticle(books[url]),
  );
  if (!missing.length && Object.keys(books).length === chineseOriginals.size)
    return;
  await Promise.all(
    missing.map(async (url) => {
      books[url] = await collect(url);
    }),
  );
  const ordered = Object.fromEntries(
    [...chineseOriginals].map((url) => [url, books[url]]),
  );
  await mkdir(new URL(".", file), { recursive: true });
  await writeFile(file, JSON.stringify(ordered, null, 2) + "\n");
}

if (import.meta.main) await prepareHealthBooks();
