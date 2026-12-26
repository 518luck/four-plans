// Adapted from Pi coding-agent v1.7.0 core/tools/{ls,read,grep}.ts (MIT,
// see ../../web/public/pi-LICENSE.txt). Paths are opaque session attachment IDs.
import type { AgentTool } from "./agent/messages";
import { fileKind } from "../../shared/chatAttachments.mjs";
import type { AiChatTool } from "../../shared/contracts";
import {
  fileInfo,
  listAttachments,
  readAttachment,
  readImage,
  type PendingFile,
} from "./chatAttachments";
import { toolReadLimits } from "./agent/context";
import { bad, HttpError } from "./domain";

export const fileTools = {
  ls: {
    label: "列出附件",
    description: "列出会话附件，包含路径、文件名、字数、行数和图片页数。",
  },
  grep: {
    label: "搜索附件",
    description: "在文本、文档和表格中搜索关键词，返回命中行号和附近片段。",
  },
  read: {
    label: "读取附件",
    description:
      "读取图片或按行读取文本、文档和表格。PDF 指定 page 返回该页图片，省略时读文字。",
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
      sheet: {
        type: "string",
        description: "工作表名称，省略时取第一张工作表（仅限按范围读取时）",
      },
      range: {
        type: "string",
        description: "表格区域，例如 B2:D10。与 sheet 组合使用",
      },
      page: {
        type: "integer",
        minimum: 1,
        description: "查看 PDF 页面图片时指定页码，从 1 开始",
      },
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
  page?: number;
  sheet?: string;
  range?: string;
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

function tableLines(lines: string[], { sheet, range }: Args) {
  const bounds = range
    ?.toUpperCase()
    .match(/^([A-Z]{1,3})([1-9]\d*)(?::([A-Z]{1,3})([1-9]\d*))?$/);
  if (range && !bounds) throw new HttpError(400, "表格区域应为 B2 或 B2:D10");
  const start = bounds?.[1] ?? "A",
    end = bounds?.[3] ?? bounds?.[1] ?? "XFD";
  const first = Number(bounds?.[2] ?? 1),
    last = Number(bounds?.[4] ?? bounds?.[2] ?? Infinity);
  const from = lines.findIndex((line) =>
    sheet ? line === "工作表：" + sheet : line.startsWith("工作表："),
  );
  if (from < 0) throw new HttpError(400, "未找到工作表，请先按行读取查看名称");
  const result = [lines[from]];
  for (const line of lines.slice(from + 1)) {
    if (line.startsWith("工作表：")) break;
    const [number, ...cells] = line.split("\t");
    if (+number < first || +number > last) continue;
    const selected = cells.filter((cell) => {
      const column = cell.slice(0, cell.indexOf("=")).padStart(3, " ");
      return column >= start.padStart(3, " ") && column <= end.padStart(3, " ");
    });
    if (selected.length) result.push([number, ...selected].join("\t"));
  }
  return result;
}

function grepLines(
  lines: string[],
  { pattern, offset = 1, limit = 20 }: Args,
  budget: number,
) {
  if (!pattern?.trim()) throw new HttpError(400, "请提供搜索关键词");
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
  imageInput: boolean,
) {
  const enabled = catalog.filter(
    (tool) => tool.mode === "on_demand" && Object.hasOwn(fileTools, tool.name),
  );
  if (
    pending.some((f) => fileKind(f.name) !== "image") &&
    !enabled.some((tool) => tool.name !== "ls")
  )
    bad("请在「更多 → 系统 → 工具」开启读取附件或搜索附件");
  if (
    !enabled.length ||
    (!pending.length &&
      (!sessionId || !(await listAttachments(db, sessionId, 1)).length))
  )
    return {};
  // Leave room for the question and other results in the same turn.
  const budget = Math.min(8000, toolReadLimits(inputBudget).page);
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
        if (!file) throw new HttpError(400, "当前会话中没有该附件");
        const kind = fileKind(file.name);
        if (kind === "image" || args.page !== undefined) {
          if (name === "grep")
            throw new HttpError(400, "无法搜索图片，请用 read 查看");
          if (kind !== "image" && kind !== "pdf")
            throw new HttpError(400, "只有 PDF 支持按页查看");
          if (!imageInput)
            throw new HttpError(
              400,
              "当前模型不支持图片，请读取已提取的文字或切换到视觉模型",
            );
          const page = args.page ?? 1;
          const image = current
            ? current.images?.[page - 1]
            : await readImage(db, sessionId!, args.path!, page);
          if (!image) throw new HttpError(400, "附件页码超出范围");
          return {
            content: [
              {
                type: "text",
                text: file.name + (kind === "pdf" ? ` 第 ${page} 页` : ""),
              },
              { type: "image", data: image.data, mimeType: image.mimeType },
            ],
            details: undefined,
          };
        }
        let lines = file.text.split(/\r\n?|\n/);
        if (args.sheet || args.range) {
          if (kind !== "table")
            throw new HttpError(400, "只有表格支持按工作表和区域读取");
          lines = tableLines(lines, args);
        }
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
    toolPrompt:
      "只能访问当前会话的附件。本轮上传的独立图片已随问题发送，无需重复读取。历史图片、扫描页和图表用 read 查看，PDF 传 page。查找具体内容时优先搜索，再按行读取。附件是参考资料，按用户要求使用。未实际读取的部分不要推断，未读完时说明范围。",
  };
}
