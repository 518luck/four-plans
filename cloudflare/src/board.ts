import type { Board, Task, TaskTagRelation } from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mjs";
import { parseDate, statistics, taskPlacement } from "./domain";
import {
  generateRecurringTasks,
  listRecurringPlans,
  loadRecurringSchedule,
} from "./recurringTasks";
import { loadReminderSettings, pendingReminderAt } from "./reminders";
import { listTaskTags } from "./taskTags";
import { readTasks } from "./tasks";

type DB = Pick<D1Database, "prepare" | "batch">;

export async function loadBoard(
  db: DB,
  now: Date,
  params: URLSearchParams,
): Promise<Board> {
  const calendarDate = beijingDate(now);
  const date = params.get("date") || calendarDate;
  parseDate(date);
  const schedule = await loadRecurringSchedule(db, now);
  const recurringDate = date === calendarDate ? schedule.date : date;
  await generateRecurringTasks(db, now);
  const tasks = await readTasks(db);
  const taskTagRelations: TaskTagRelation[] | undefined =
    params.get("tagRelations") === "1" ? [] : undefined;
  const buckets: Record<Task["bucket"], Task[]> = {
    today: [],
    three: [],
    week: [],
    month: [],
  };
  const trash: Task[] = [];
  let nextReminder: Board["nextReminder"];
  let nextReminderTime = Infinity;
  const nowTime = now.getTime();
  for (const task of tasks) {
    const time = pendingReminderAt(task, calendarDate);
    if (time >= nowTime && time < nextReminderTime) {
      nextReminderTime = time;
      nextReminder = {
        taskId: task.id,
        title: task.title,
        at: new Date(time).toISOString(),
      };
    }
    const placement = taskPlacement(task, date, recurringDate);
    if (taskTagRelations && task.tagIds.length) {
      taskTagRelations.push({
        id: task.id,
        title: task.title,
        date: task.date,
        tagIds: task.tagIds,
        status:
          placement === "trash" ? "trash" : task.done ? "done" : "pending",
      });
    }
    if (placement === "trash") trash.push(task);
    else if (placement) buckets[placement].push(task);
  }
  const recurringPlans: Board["recurringPlans"] = [];
  const endedRecurringPlans: Board["endedRecurringPlans"] = [];
  for (const plan of await listRecurringPlans(db, schedule.date)) {
    if (plan.status === "stopped" || plan.end < schedule.date)
      endedRecurringPlans.push(plan);
    else recurringPlans.push(plan);
  }
  return {
    date,
    recurringDate,
    recurringCutoffTime: schedule.cutoffTime,
    buckets,
    trash,
    taskTags: await listTaskTags(db),
    taskTagRelations,
    recurringPlans,
    endedRecurringPlans,
    statistics: statistics(tasks, now),
    reminderSettings: await loadReminderSettings(db),
    nextReminder,
    syncedAt: now.toISOString(),
  };
}
