import type { BoardToolName } from "./boardTools";
import {
  BUCKET_ORDER,
  TAG_NAME_LIMIT,
  TASK_IMPORTANCE_LEVELS,
  TASK_NOTES_LIMIT,
  TASK_TITLE_LIMIT,
} from "./contracts";

const bucket = { type: "string", enum: BUCKET_ORDER };
const id = {
  type: "string",
  description: "本轮 read_plan_board 返回的计划 ID",
};
const date = { type: "string", description: "北京时间 YYYY-MM-DD" };
export const planTagIds = {
  type: "array",
  items: { type: "string" },
  description: "计划标签 ID，可通过 read_plan_board 查询",
};

function object<T extends Record<string, unknown>>(
  properties: T,
  ...required: string[]
) {
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  } as const;
}

export const boardToolParameters = {
  read_plan_board: object({
    bucket,
    keyword: { type: "string" },
    done: { type: "boolean" },
    page: { type: "integer", minimum: 1 },
    tagsOnly: { type: "boolean", description: "列出可用计划标签及 ID" },
    quoteOnly: { type: "boolean", description: "只看今日已保存的语录" },
    id: { type: "string", description: "按 ID 查看单项完整备注、标签和提醒" },
  }),
  update_plan: object(
    {
      id,
      title: { type: "string", minLength: 1, maxLength: TASK_TITLE_LIMIT },
      notes: { type: "string", maxLength: TASK_NOTES_LIMIT },
    },
    "id",
  ),
  set_plan_completion: object({ id, done: { type: "boolean" } }, "id", "done"),
  set_plan_importance: object(
    { id, importance: { type: "integer", enum: TASK_IMPORTANCE_LEVELS } },
    "id",
    "importance",
  ),
  move_plan: object({ id, bucket, date }, "id", "bucket"),
  set_plan_deadline: object(
    {
      id,
      deadline: date,
      remainingDays: {
        type: "integer",
        minimum: 1,
        description: "含今天，与 deadline 二选一",
      },
    },
    "id",
  ),
  set_plan_reminder: object(
    {
      id,
      reminderTime: { type: "string", description: "HH:mm，空字符串表示关闭" },
      reminderDate: date,
      reminderAdvance: { type: "integer", minimum: 0, maximum: 120 },
    },
    "id",
    "reminderTime",
  ),
  create_plan_tag: object(
    {
      name: { type: "string", maxLength: TAG_NAME_LIMIT },
      color: { type: "string", description: "#RRGGBB" },
      description: { type: "string", maxLength: 500 },
    },
    "name",
    "color",
  ),
  set_plan_tags: object(
    {
      id,
      tagIds: planTagIds,
      mode: {
        type: "string",
        enum: ["add", "remove", "replace"],
        description: "replace 配空数组清空",
      },
    },
    "id",
    "mode",
    "tagIds",
  ),
  shelve_plan: object({ id }, "id"),
  trash_plan: object({ id }, "id"),
  set_recurring_cutoff: object(
    { cutoffTime: { type: "string", description: "北京时间 HH:mm" } },
    "cutoffTime",
  ),
  show_plan_board: object({
    focus: {
      type: "string",
      enum: [...BUCKET_ORDER, "all"],
      description: "all 还原四宫格",
    },
    completed: object(
      { bucket, expanded: { type: "boolean" } },
      "bucket",
      "expanded",
    ),
  }),
  refresh_daily_quote: object({}),
} satisfies Record<BoardToolName, ReturnType<typeof object>>;
