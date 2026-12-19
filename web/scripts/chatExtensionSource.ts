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
      throw new Error(`找不到扩展源码片段 ${file} · ${from} … ${through}`);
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
const compact = sourceFile("chatCompaction.ts");
const loop = sourceFile("agent/loop.ts");
const model = sourceFile("chatModel.ts");
const streams = sourceFile("chatStreams.ts");

export const chatExtensionSource = {
  titleTrigger: [
    chat(/const newChat =/),
    chat(/const titleTool =/, /: undefined;$/),
  ],
  titleRequest: [
    title(/^export async function generateChatTitle/, /const user =/),
    title(/const settle =/, /^\s*\}\);$/),
  ],
  titleResult: [
    title(/const line = result/, /^\}$/),
    chat(/const firstSentence =/, /\.join\(""\);/),
  ],
  compactTrigger: [
    compact(/const historyLimit =/, /const contextBudget =/),
    compact(/^export function chatInputBudget/, /^\}$/),
    compact(/const knownWindow =/, /return \{ history: recent\.reverse/),
  ],
  compactRetention: [
    compact(/^function fitHistory/, /^\}$/),
    compact(/const output = Math.min\(summaryBudget/, /retained\.pop\(\);/),
  ],
  compactSummary: [
    compact(/const summaryPrompt =/, /const summaryBudget =/),
    compact(/const fallback =/, /^\s*\};$/),
    compact(/const payload =/, /JSON\.stringify\(\{ previousSummary/),
    compact(/const batch = takeBatch/, /\.slice\(0, output/),
    compact(/if \(position === checkpoint\.position\)/, /^  \}$/),
    chat(/if \(context\?\.checkpoint\) \{/, /^    \}$/),
  ],
  watchdogLoop: [
    streams(/export const chatTimeout =/),
    model(/const timeout = AbortSignal\.timeout/, /const toolRunSignal =/),
    model(/signal: tools\.length/),
    loop(/const output = await runAgentLoop\(/, /^  \);$/),
  ],
  watchdogKey: [
    loop(/^function callKey/, /^\}$/),
    loop(/const attempts = new Map/, /^\s*>\(\);$/),
    loop(/beforeToolCall: async/, /^    \},$/),
  ],
  watchdogResult: [
    model(/refreshableTools: \[/),
    loop(/afterToolCall: async/, /^    \},$/),
  ],
};
