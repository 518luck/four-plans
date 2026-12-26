import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import timers from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseHTML } from "linkedom";
import { chineseOriginals, handbook } from "../src/healthLibrary.ts";
import { readArticle } from "../src/healthBooks.ts";
import { readHandbook } from "./healthHandbook.ts";

export const healthBooksDirectory = fileURLToPath(
  new URL("../../cloudflare/health-originals/", import.meta.url),
);

async function download(url) {
  for (let attempt = 1; ; attempt++) {
    let status;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
      if (response.ok)
        return await (url === handbook
          ? response.arrayBuffer()
          : response.text());
      status = response.status;
      await response.body?.cancel();
      throw new Error(`HTTP ${status}`);
    } catch (error) {
      const transient =
        !status || status === 408 || status === 429 || status >= 500;
      if (!transient || attempt === 3) throw error;
      console.warn(
        `${url} 第 ${attempt} 次下载失败，准备重试（${error.cause?.code ?? error.message}）`,
      );
      await timers.setTimeout(attempt * 1000);
    }
  }
}

async function collect(url) {
  const data = await download(url);
  if (url === handbook) return readHandbook(data);
  const { document } = parseHTML(data);
  const article = readArticle(document);
  if (
    !article.date ||
    !article.sections.every((section) => section.body.trim())
  )
    throw new Error("无法识别原文日期或正文");
  return article;
}

// 正文保存在项目的私有目录。已有的书目直接复用，补齐后再写入。
export async function prepareHealthBooks(directory = healthBooksDirectory) {
  const file = join(directory, "books.json");
  const books = JSON.parse(
    await readFile(file, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return "{}";
    }),
  );
  const missing = [...chineseOriginals].filter((url) => !books[url]);
  if (!missing.length && Object.keys(books).length === chineseOriginals.size)
    return false;
  await Promise.all(
    missing.map(async (url) => {
      try {
        books[url] = await collect(url);
      } catch (cause) {
        throw new Error(`准备健康书库失败 ${url}（${cause.message}）`, {
          cause,
        });
      }
    }),
  );
  const ordered = Object.fromEntries(
    [...chineseOriginals].map((url) => [url, books[url]]),
  );
  await mkdir(directory, { recursive: true });
  await writeFile(file, JSON.stringify(ordered, null, 2) + "\n");
  return true;
}

if (import.meta.main) await prepareHealthBooks();
