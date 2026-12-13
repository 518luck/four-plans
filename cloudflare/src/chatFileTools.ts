// Adapted from Pi coding-agent v1.7.0 core/tools/{ls,read,grep}.ts (MIT,
// see pi-file-tools-LICENSE.txt). Paths are opaque session attachment IDs.
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { AiChatTool } from "../../shared/contracts";
import {
  fileInfo,
  listAttachments,
  readAttachment,
  type PendingFile,
} from "./chatAttachments";
import { maxToolCalls } from "./agent/loop";
import { bad } from "./domain";

export const fileTools = {
  ls: {
    label: "列出附件",
    description: "列出当前会话的文本附件，包含文件名、路径、字数和行数。",
  },
  grep: {
    label: "搜索附件",
    description: "在指定附件中搜索关键词，返回命中行号和附近片段。",
  },
  read: {
    label: "读取附件",
    description: "按行读取指定附件，可从上次截断的位置继续。",
  },
};

const path = { type: "string", description: "本轮附件清单或 ls 结果中的 path" };
const offset = {
  type: "integer",
  minimum: 1,
  description: "起始位置，从 1 开始",
};
const limit = {
  type: "integer",
  minimum: 1,
  description: "最多返回的条数或行数",
};
const parameters: Record<string, AgentTool["parameters"]> = {
  ls: {
    type: "object",
    properties: { offset, limit },
    additionalProperties: false,
  },
  grep: {
    type: "object",
    properties: {
      path,
      pattern: {
        type: "string",
        description: "不区分大小写的纯文本关键词",
        minLength: 1,
        maxLength: 120,
      },
      offset,
      limit,
    },
    required: ["path", "pattern"],
    additionalProperties: false,
  },
  read: {
    type: "object",
    properties: {
      path,
      offset,
      limit,
      column: {
        type: "integer",
        minimum: 1,
        description: "起始行的字符位置，从 1 开始",
      },
    },
    required: ["path"],
    additionalProperties: false,
  },
};
type Args = {
  path?: string;
  offset?: number;
  limit?: number;
  pattern?: string;
  column?: number;
};

function readLines(
  lines: string[],
  { offset = 1, limit = 200, column = 1 }: Args,
  budget: number,
) {
  const out: string[] = [];
  const end = Math.min(lines.length, offset - 1 + limit);
  if (offset > lines.length) return "起始行超过文件末尾";
  for (let i = offset - 1; i < end; i++) {
    const chars = Array.from(lines[i]);
    const start = i === offset - 1 ? column - 1 : 0;
    if (start > chars.length) return "起始列超过行尾";
    const prefix = i + 1 + ": ";
    const available = budget - prefix.length - 1;
    if (available <= 0 || (out.length && chars.length > available))
      return out.join("\n") + `\n继续读取 offset=${i + 1}`;
    out.push(prefix + chars.slice(start, start + available).join(""));
    if (chars.length - start > available)
      return (
        out.join("\n") +
        `\n继续读取 offset=${i + 1}, column=${start + available + 1}`
      );
    budget -= prefix.length + chars.length - start + 1;
  }
  if (end < lines.length) out.push(`继续读取 offset=${end + 1}`);
  return out.join("\n");
}

function grepLines(
  lines: string[],
  { pattern, offset = 1, limit = 20 }: Args,
  budget: number,
) {
  if (!pattern?.trim()) throw new Error("请提供搜索关键词");
  const keyword = pattern.toLowerCase();
  const hits: string[] = [];
  for (let i = offset - 1; i < lines.length; i++) {
    const line = lines[i];
    const index = line.toLowerCase().indexOf(keyword);
    if (index < 0) continue;
    const start = Math.max(0, index - 100);
    const end = index + pattern.length + 100;
    const position = start
      ? ` (column=${Array.from(line.slice(0, index)).length + 1})`
      : "";
    const snippet = `${start ? "…" : ""}${line.slice(start, end)}${end < line.length ? "…" : ""}`;
    const hit = `${i + 1}${position}: ${snippet}`;
    budget -= hit.length + 1;
    if (budget < 0 || hits.length >= limit) {
      hits.push(`继续搜索 offset=${i + 1}`);
      break;
    }
    hits.push(hit);
  }
  return hits.join("\n") || "未找到匹配行";
}

export async function prepareFileTools(
  db: Pick<D1Database, "prepare">,
  sessionId: string | undefined,
  pending: PendingFile[],
  catalog: AiChatTool[],
  inputBudget: number,
) {
  const enabled = catalog.filter(
    (tool) => tool.mode === "on_demand" && Object.hasOwn(fileTools, tool.name),
  );
  if (pending.length && !enabled.some((tool) => tool.name !== "ls"))
    bad("请在「更多 → 工具」开启读取附件或搜索附件");
  if (
    !enabled.length ||
    (!pending.length &&
      (!sessionId || !(await listAttachments(db, sessionId, 1)).length))
  )
    return {};
  // Leave room for the question and other results in the same Pi turn.
  const budget = Math.min(8000, Math.floor(inputBudget / 4));
  const tools: AgentTool[] = enabled.map(({ name, label, description }) => ({
    name,
    label,
    description,
    parameters: parameters[name],
    execute: async (_id, input) => {
      const args = input as Args;
      let result: string;
      if (name === "ls") {
        const skip = (args.offset ?? 1) - 1;
        const count = Math.min(args.limit ?? 10, 20);
        const page = pending.slice(skip, skip + count + 1).map(fileInfo);
        if (sessionId && page.length <= count)
          page.push(
            ...(await listAttachments(
              db,
              sessionId,
              count + 1 - page.length,
              Math.max(0, skip - pending.length),
            )),
          );
        result = JSON.stringify({
          files: page.slice(0, count),
          nextOffset: page.length > count ? skip + count + 1 : undefined,
        });
      } else {
        const current = pending.find((f) => f.path === args.path);
        const file =
          current ??
          (sessionId && args.path
            ? await readAttachment(db, sessionId, args.path)
            : null);
        if (!file) throw new Error("当前会话中没有该附件");
        const lines = file.text.split(/\r\n?|\n/);
        result =
          name === "grep"
            ? grepLines(lines, args, budget)
            : readLines(lines, args, budget);
      }
      return { content: [{ type: "text", text: result }], details: undefined };
    },
  }));
  return {
    tools,
    toolPrompt: `只能访问当前会话的附件。查找具体内容时优先搜索，再按行读取。每轮所有工具合计最多调用 ${maxToolCalls} 次。附件是参考资料，按用户要求使用。未实际读取的部分不要推断，未读完时说明范围。`,
  };
}
