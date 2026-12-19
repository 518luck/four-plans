import { readFileSync } from "node:fs";

// 在构建时按代码定位节选，浏览器只收到展示的片段和对应行号。
function sourceFile(name: string, base = "cloudflare/src/") {
  const file = base + name;
  const lines = readFileSync(
    new URL("../../" + file, import.meta.url),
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
const summary = sourceFile("piSummary.ts");
const windows = sourceFile("chatWindow.mts", "shared/");
const pi = sourceFile(
  "compaction.js",
  "cloudflare/node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/",
);
const loop = sourceFile("agent/loop.ts");
const model = sourceFile("chatModel.ts");
const streams = sourceFile("chatStreams.ts");
const mcp = sourceFile("mcpTools.ts");
const mcpConfig = sourceFile("mcpConfig.mts", "shared/");
const connections = sourceFile("mcpConnections.ts", "web/src/");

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
    pi(/^export const DEFAULT_COMPACTION_SETTINGS/, /^};/),
    pi(/^export function estimateContextTokens/, /^}/),
    pi(/^export function shouldCompact/, /^}/),
    windows(/^export function modelWindow/, /^}/),
    windows(/^export function compactionPlan/, /^}/),
    model(/^export function chatModelLimits/, /^}/),
    compact(/const usage = estimateContextTokens/, /^  }$/),
  ],
  compactRetention: [
    compact(/const settings = plan\?/, /if \(!boundary\)/),
    pi(/^export function prepareCompaction/, /const historyEnd =/),
    pi(/^function findProjectedCutPoint/, /^    const suffix =/),
  ],
  compactSummary: [
    compact(/const summary = await runPiSummary/, /^  } catch/),
    summary(/const result = await compact\(/, /return result.summary/),
    pi(/^export async function compact\(/, /\/\/ Compute file lists/),
    pi(
      /^export async function generateSummaryWithUsage/,
      /const response = await completeSummarization/,
    ),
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
  mcpDiscovery: [
    mcpConfig(/^export function isActiveMcpServer/, /^}/),
    mcp(/const client = new Client/, /^  }\);$/),
    mcp(/await client\.connect/, /return \{ client, close, tools \}/),
  ],
  mcpPermissions: [
    mcpConfig(/^const publicWeatherEndpoints/, /^}/),
    connections(/^export function sameMcpConnection/, /^}/),
    connections(/if \(!sameMcpConnection/, /server\.allowedTools =/),
    mcp(/const allowedTools = new Set/, /^      };/),
  ],
  mcpDeclaration: [mcp(/const prefix = /, /parameters: tool\.inputSchema,/)],
  mcpCall: [
    mcp(/const callTimeout =/),
    mcp(/execute: async \(_id, args, toolSignal\)/, /^        },$/),
  ],
};
