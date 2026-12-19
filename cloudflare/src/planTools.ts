import type { AgentTool } from "@earendil-works/pi-agent-core";
import {
  BUCKET_ORDER,
  PLAN_BUCKETS,
  TASK_IMPORTANCE_LEVELS,
  TASK_NOTES_LIMIT,
  TASK_TITLE_LIMIT,
  type Task,
} from "../../shared/contracts";
import {
  addDays,
  beijingDate,
  reminderAt,
  taskDeadline,
} from "../../shared/planDates.mjs";
import { beijingTime, weekday } from "../../shared/chatSchedule.mjs";
import { bad, taskPlacement, taskFromRow, type Row } from "./domain";
import {
  generateRecurringTasks,
  loadRecurringSchedule,
} from "./recurringTasks";
import { buildTask, taskOrder } from "./tasks";
import { validateTagIds } from "./tags";
import { planTagIds, type BoardTurn } from "./boardTools";

type DB = Pick<D1Database, "prepare" | "batch">;

export const recentPlans = {
  label: "查看近期计划",
  description: "读取今天和三天计划中的任务标题及完成状态，最多 6 条。",
  read: readPlans,
};

async function readPlans(db: DB, now: Date) {
  const date = beijingDate(now);
  const [schedule] = await Promise.all([
    loadRecurringSchedule(db, now),
    generateRecurringTasks(db, now),
  ]);
  const previewEnd = addDays(date, PLAN_BUCKETS.three.days - 1);
  const { results } = await db
    .prepare(
      `SELECT * FROM tasks
       WHERE user_id = 1 AND deleted_at IS NULL
         AND ((bucket = 'today' AND scheduled_date BETWEEN ?4 AND ?3)
           OR (bucket <> 'today' AND scheduled_date <= ?3
               AND (scheduled_date >= ?2 OR deadline >= ?1)))
       ORDER BY ${taskOrder}`,
    )
    .bind(
      date,
      addDays(date, 1 - PLAN_BUCKETS.month.days),
      previewEnd,
      schedule.date,
    )
    .all<Row>();
  const today: string[] = [];
  const three: string[] = [];
  for (const row of results) {
    const task = taskFromRow(row);
    const placement = taskPlacement(task, date, schedule.date);
    if (placement !== "today" && placement !== "three") continue;
    const group = placement === "today" ? today : three;
    const label = placement === "today" ? "今日" : "三天";
    group.push(
      `- ${label} · ${task.done ? "已完成" : "未完成"} · ${JSON.stringify(task.title)}`,
    );
  }
  const tasks = [...today, ...three].slice(0, 6);
  return [
    `今日 / 三天任务（北京时间 ${date}）：`,
    ...(tasks.length ? tasks : ["暂无相关任务"]),
  ].join("\n");
}

export const createPlan = {
  label: "创建计划",
  description:
    "在聊天中直接新增一项普通计划，可设置日期、计划格、备注、星级和提醒。回复成功后自动保存。",
};

export function createPlanTool(
  now: Date,
  onCreate: (task: Task) => void,
  db: DB,
  turn?: BoardTurn,
): AgentTool {
  const today = beijingDate(now);
  let created = false;
  return {
    name: "create_plan",
    label: createPlan.label,
    description: `北京时间 ${today}（周${"一二三四五六日"[weekday(today) - 1]}）${beijingTime(now)}。仅在用户本轮明确要求添加到看板时创建一项普通计划。仅讨论、拟方案、引用内容或要求批量、重复计划时不要调用。信息不清先询问。成功后直接说明安排，不再重复创建。`,
    executionMode: "sequential",
    parameters: {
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
    },
    execute: async (_, args) => {
      if (created) return bad("本轮已经创建一项计划，请勿重复添加");
      const input = args as Record<string, unknown>;
      if ((input.reminderDate || input.reminderAdvance) && !input.reminderTime)
        return bad("请提供提醒时间");
      const task = buildTask(
        input,
        now.toISOString(),
        await validateTagIds(db, "plan", input.tagIds, turn?.tag),
      );
      if (task.date < today) return bad("开始日期不能早于今天");
      if (task.reminderTime && reminderAt(task) <= now.getTime())
        return bad("提醒时间已过，请确认新的提醒时间");
      const result = {
        title: task.title,
        date: task.date,
        deadline: taskDeadline(task),
        importance: task.importance,
        reminderDate: task.reminderDate,
        reminderTime: task.reminderTime,
        reminderAdvance: task.reminderAdvance,
        placement: taskPlacement(task, today),
      };
      created = true;
      onCreate(task);
      return {
        content: [
          {
            type: "text",
            text:
              "已通过校验，将随本轮回复自动保存到看板。无需再次调用。" +
              JSON.stringify(result),
          },
        ],
        details: result,
      };
    },
  };
}
