import { readFileSync } from "node:fs";

// 在构建时按代码定位节选，浏览器只收到展示的片段和对应行号。
function sourceFile(file: string) {
  const lines = readFileSync(
    new URL("../../cloudflare/src/" + file, import.meta.url),
    "utf8",
  ).split(/\r?\n/);
  return (from: RegExp, through = from) => {
    const start = lines.findIndex((line) => from.test(line));
    const end = lines.findIndex((line, i) => i >= start && through.test(line));
    if (start < 0 || end < 0)
      throw new Error(`找不到标题源码片段 ${file} · ${from} … ${through}`);
    const block = lines.slice(start, end + 1);
    const indent = Math.min(
      ...block.filter(Boolean).map((line) => line.search(/\S/)),
    );
    return {
      file,
      start: start + 1,
      end: end + 1,
      code: block.map((line) => line.slice(indent)).join("\n"),
    };
  };
}

const chat = sourceFile("aiChat.ts");
const title = sourceFile("chatTitle.ts");

export const chatTitleSource = {
  trigger: [
    chat(/const newChat =/),
    chat(/const titleTool =/, /: undefined;$/),
  ],
  request: [
    title(/^export async function generateChatTitle/, /const user =/),
    title(/const settle =/, /^\s*\}\);$/),
  ],
  result: [
    title(/const line = result/, /^\}$/),
    chat(/const firstSentence =/, /\.join\(""\);/),
  ],
};
