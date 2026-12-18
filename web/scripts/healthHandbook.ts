interface Line {
  text: string;
  x: number;
  height: number;
}

export interface Paragraph {
  text: string;
  heading?: boolean;
  entry?: number;
}

export function isCompleteHandbook(paragraphs: Paragraph[]) {
  if (!Array.isArray(paragraphs)) return false;
  let count = 0;
  for (const paragraph of paragraphs) {
    if (typeof paragraph?.text !== "string" || !paragraph.text.trim())
      return false;
    if (paragraph.entry === undefined) continue;
    count++;
    if (paragraph.entry !== count) return false;
  }
  return count === 66;
}

// 2024 年版的正文左边距为 90pt，首行缩进到 114pt 或 117pt。
// 同页可能有多个条目，按原条号定位，跨页的自然段仍连在一起。
export function handbookParagraphs(pages: Line[][]) {
  const paragraphs: Paragraph[] = [];
  let next = 1;
  for (const [index, lines] of pages.entries()) {
    for (const [i, line] of lines.entries()) {
      const text = line.text.trim();
      if (!text || (i === 0 && text === String(index + 1))) continue;
      const heading = line.height > 15;
      const number = Number(text.match(/^(\d+)[.．](?!\d)/)?.[1]);
      const entry = number === next ? next++ : undefined;
      const last = paragraphs.at(-1);
      if (
        heading ||
        entry ||
        !last ||
        last.heading ||
        line.x > 105 ||
        /^\[\d+\]/.test(text)
      ) {
        paragraphs.push({ text, heading, entry });
      } else {
        last.text += text;
      }
    }
  }
  if (!isCompleteHandbook(paragraphs))
    throw new Error("无法识别《释义》的全部条目");
  return paragraphs;
}

export async function readHandbook(data: ArrayBuffer) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(data),
    useSystemFonts: true,
  });
  try {
    const doc = await task.promise;
    const pages: Line[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const lines: Line[] = [];
      let line: Line | undefined;
      for (const item of (await page.getTextContent()).items) {
        if (!("str" in item)) continue;
        if (!line && item.str.trim()) {
          line = { text: "", x: item.transform[4], height: item.height };
          lines.push(line);
        }
        if (line) line.text += item.str;
        if (item.hasEOL) line = undefined;
      }
      pages.push(lines);
    }
    return handbookParagraphs(pages);
  } finally {
    await task.destroy();
  }
}
