import {
  BUCKET_ORDER,
  TASK_IMPORTANCE_LEVELS,
  TASK_NOTES_LIMIT,
  TASK_TITLE_LIMIT,
} from "./contracts";
import { planTagIds } from "./boardToolParameters";

export const noParameters = {
  type: "object",
  properties: {},
  additionalProperties: false,
};

export const createPlanParameters = {
  type: "object",
  additionalProperties: false,
  required: ["title", "date", "bucket"],
  properties: {
    tagIds: planTagIds,
    title: { type: "string", minLength: 1, maxLength: TASK_TITLE_LIMIT },
    date: {
      type: "string",
      description: "开始日期 YYYY-MM-DD，今天或以后",
    },
    bucket: {
      type: "string",
      enum: BUCKET_ORDER,
      description:
        "单日（含明天）选 today，三天 three，七天 week，三十天 month",
    },
    notes: { type: "string", maxLength: TASK_NOTES_LIMIT },
    importance: {
      type: "integer",
      enum: TASK_IMPORTANCE_LEVELS,
      description: "1–5 星，默认 1 星",
    },
    reminderTime: {
      type: "string",
      description: "仅用户要求提醒时填写，HH:mm，24 小时制",
    },
    reminderDate: {
      type: "string",
      description: "提醒日期 YYYY-MM-DD，默认同开始日期",
    },
    reminderAdvance: {
      type: "integer",
      minimum: 0,
      maximum: 120,
      description: "提前提醒的分钟数",
    },
  },
};

export const rescheduleParameters = {
  type: "object",
  additionalProperties: false,
  required: ["moves"],
  properties: {
    moves: {
      type: "array",
      minItems: 1,
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "date"],
        properties: {
          id: { type: "string" },
          date: { type: "string", description: "YYYY-MM-DD，今天或以后" },
        },
      },
    },
  },
};

export function historyParameters(sources: string[]) {
  const date = { type: "string", description: "YYYY-MM-DD，含当天" };
  return {
    type: "object",
    additionalProperties: false,
    required: ["source"],
    properties: {
      source: { type: "string", enum: sources },
      start: date,
      end: date,
      keyword: { type: "string", maxLength: 80 },
      alternatives: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 80 },
        maxItems: 3,
        description:
          "补充同义或相关说法，与 keyword 任一匹配即可，如换工作、离职、跳槽。",
      },
      page: { type: "integer", minimum: 1 },
      offset: {
        type: "integer",
        minimum: 0,
        description: "从第几个字符开始续读，起点为0，默认定位到关键词附近",
      },
    },
  };
}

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
export const fileToolParameters = {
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
