import type { Paragraph } from "./healthHandbook";

export interface Article {
  title: string;
  date?: string;
  sections: { question?: string; body: string }[];
}
export type Book = Article | Paragraph[];

function savedBook(url: string): Book | undefined {
  try {
    const value = localStorage.getItem("health.reading:" + url);
    if (!value) return;
    const book: Book = JSON.parse(value);
    if (Array.isArray(book) ? book.length : book.title && book.sections.length)
      return book;
  } catch {
    // 浏览器禁用本地存储时仍可在线阅读。
  }
}

export function missingBooks(urls: Iterable<string>) {
  return Array.from(urls).filter((url) => !savedBook(url));
}

// 后台准备和点击阅读共用下载。关闭阅读窗口不应中断资料的本地保存。
const pending = new Map<string, Promise<Book>>();

export async function localBook(url: string, download: () => Promise<Book>) {
  const book = savedBook(url);
  if (book) return book;
  const current = pending.get(url);
  if (current) return current;
  const task = download()
    .then((result) => {
      try {
        localStorage.setItem("health.reading:" + url, JSON.stringify(result));
      } catch {
        // 存储空间不足时返回本次内容，目录会显示仍未保存的份数。
      }
      return result;
    })
    .finally(() => pending.delete(url));
  pending.set(url, task);
  return task;
}
